/**
 * Integration tests for safeguarding the records: the missing and misplaced register (reported by hand, from the
 * desk and from a stocktake), stocktaking a location, condition notes from the desk and from inspections, the
 * searcher history with its CSV export, and the closing-time alert.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { models } from '../src/database/models/index.js';
import { clearSettingsCache } from '../src/services/settings.service.js';
import { closingTimeAlert } from '../src/modules/safeguarding/safeguarding.service.js';
import { loginAs, publishedItem, searcherWithPass, uniq } from './helpers.js';

let archivist;
let head;
let attendant;

/**
 * Sets the last time of day records are fetched, so the tests do not depend on when they run.
 *
 * @param {string|null} value "HH:MM", or null for the default.
 */
async function setLastRequestTime(value) {
  const row = await models.SystemSetting.findOne({ where: { key: 'searchRoom.lastRequestTime' } });
  if (value === null) await row?.destroy();
  else if (row) await row.update({ value });
  else await models.SystemSetting.create({ key: 'searchRoom.lastRequestTime', value, category: 'searchRoom' });
  clearSettingsCache();
}

beforeAll(async () => {
  [archivist, head, attendant] = await Promise.all([loginAs('archivist'), loginAs('head'), loginAs('attendant')]);
  await setLastRequestTime('23:59');
});
afterAll(() => setLastRequestTime(null));

describe('the missing register', () => {
  it('records a missing record, stops it being asked for, and closes the entry when it is found', async () => {
    const item = await publishedItem(archivist, head);
    const searcher = await searcherWithPass('Missing');

    const report = await archivist
      .post('/api/v1/safeguarding/missing')
      .send({ itemId: item.id, details: 'Not on its shelf', lastSeen: 'Issued in March' });
    expect(report.status).toBe(201);
    expect(report.body.data).toMatchObject({ status: 'open', kind: 'missing', source: 'report' });
    expect(report.body.data.number).toMatch(/^MIS\/\d{4}\/\d{4}$/);
    // Only one open entry per record.
    expect(
      (await archivist.post('/api/v1/safeguarding/missing').send({ itemId: item.id, details: 'Again' })).status,
    ).toBe(409);

    const ask = await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: item.id });
    expect(ask.status).toBe(409);
    expect(ask.body.error.message).toMatch(/missing register/);

    const list = await archivist
      .get('/api/v1/safeguarding/missing')
      .query({ status: 'open', q: item.archivalReference });
    expect(list.body.data.map((m) => m.id)).toContain(report.body.data.id);

    // Writing off is for the Senior Archivist; the Archivist records it found.
    const id = report.body.data.id;
    expect((await archivist.post(`/api/v1/safeguarding/missing/${id}/write-off`).send({ note: 'Lost' })).status).toBe(
      403,
    );
    expect((await archivist.post(`/api/v1/safeguarding/missing/${id}/found`).send({ note: '' })).status).toBe(422);
    const found = await archivist
      .post(`/api/v1/safeguarding/missing/${id}/found`)
      .send({ note: 'Found misfiled two boxes along', foundAt: 'Bay A, shelf 3' });
    expect(found.body.data).toMatchObject({ status: 'found', foundAt: 'Bay A, shelf 3' });
    expect((await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: item.id })).status).toBe(201);
  });

  it('reports a record not found when it is fetched for a searcher, and tells the searcher', async () => {
    const item = await publishedItem(archivist, head);
    const searcher = await searcherWithPass('NotFound');
    const p = (await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: item.id })).body.data;
    const res = await attendant
      .post(`/api/v1/searchroom/productions/${p.id}/not-found`)
      .send({ note: 'Bay A checked' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'open', source: 'desk', productionId: p.id });
    expect((await models.Production.findByPk(p.id)).status).toBe('cancelled');
    const told = await models.Notification.findOne({ where: { userId: searcher.user.id, entityId: p.id } });
    expect(told.title).toMatch(/Not available today/);
  });
});

describe('stocktaking', () => {
  it('checks a location, adds a record found there that belongs elsewhere, and reports the differences', async () => {
    const [shelf] = await models.Shelf.findOrCreate({ where: { name: `Stocktake shelf ${uniq('S')}` } });
    const items = [];
    for (let i = 0; i < 3; i += 1) items.push(await publishedItem(archivist, head, { shelfId: shelf.id }));
    const stray = await publishedItem(archivist, head);
    // A fourth record on the shelf is out in the search room: it is accounted for, not missing.
    const lent = await publishedItem(archivist, head, { shelfId: shelf.id });
    const reader = await searcherWithPass('Stocktake');
    const lp = (await reader.post('/api/v1/searchroom/me/productions').send({ itemId: lent.id })).body.data;
    await attendant.post(`/api/v1/searchroom/searchers/${reader.user.id}/sign-in`).send({});
    await attendant.post(`/api/v1/searchroom/productions/${lp.id}/issue`).send({ condition: 'good' });

    expect((await attendant.post('/api/v1/safeguarding/stocktakes').send({ shelfId: shelf.id })).status).toBe(403);
    expect((await archivist.post('/api/v1/safeguarding/stocktakes').send({})).status).toBe(400);
    const start = await archivist.post('/api/v1/safeguarding/stocktakes').send({ shelfId: shelf.id });
    expect(start.status).toBe(201);
    const st = start.body.data;
    expect(st.number).toMatch(/^STK\//);
    expect(st.counts).toMatchObject({ total: 4, pending: 3, present: 1 });
    expect(st.entries.find((e) => e.itemId === lent.id).note).toMatch(/Out in the search room, issued to/);
    expect((await archivist.post('/api/v1/safeguarding/stocktakes').send({ shelfId: shelf.id })).status).toBe(409);

    const entry = (itemId) => st.entries.find((e) => e.itemId === itemId);
    const base = `/api/v1/safeguarding/stocktakes/${st.id}`;
    expect(
      (
        await archivist
          .patch(`${base}/entries/${entry(items[0].id).id}`)
          .send({ result: 'missing', note: 'Gap in the box' })
      ).status,
    ).toBe(200);
    expect(
      (await archivist.patch(`${base}/entries/${entry(items[1].id).id}`).send({ result: 'elsewhere' })).status,
    ).toBe(400);
    await archivist
      .patch(`${base}/entries/${entry(items[1].id).id}`)
      .send({ result: 'elsewhere', foundAt: 'Shelf below', condition: 'poor' });

    // Cannot complete while a record is unchecked; the rest are marked present.
    expect((await archivist.post(`${base}/complete`)).status).toBe(409);
    const extra = await archivist.post(`${base}/entries`).send({ reference: stray.archivalReference.toLowerCase() });
    expect(extra.status).toBe(201);
    expect(extra.body.data).toMatchObject({ expected: false, result: 'unexpected' });
    expect((await archivist.post(`${base}/mark-present`)).body.data.marked).toBe(1);

    const done = await archivist.post(`${base}/complete`);
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ status: 'completed' });
    expect(done.body.data.counts).toMatchObject({ present: 2, missing: 1, elsewhere: 1, unexpected: 1 });

    const open = await models.MissingRecord.findAll({ where: { stocktakeId: st.id }, order: [['number', 'ASC']] });
    expect(open.map((m) => [m.itemId, m.kind]).sort()).toEqual(
      [
        [items[0].id, 'missing'],
        [items[1].id, 'misplaced'],
        [stray.id, 'misplaced'],
      ].sort(),
    );
    expect((await models.Item.findByPk(items[1].id)).condition).toBe('poor');
    expect((await archivist.post(`${base}/cancel`).send({ reason: 'Too late' })).status).toBe(409);
  });
});

describe('condition and searcher history', () => {
  it('notes condition at the desk and at inspection, and lists who had the record', async () => {
    const item = await publishedItem(archivist, head);
    const searcher = await searcherWithPass('History');
    const p = (await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: item.id })).body.data;
    const visit = await attendant.post(`/api/v1/searchroom/searchers/${searcher.user.id}/sign-in`).send({ seat: 'B2' });
    await attendant.post(`/api/v1/searchroom/productions/${p.id}/issue`).send({ condition: 'fair' });
    await attendant
      .post(`/api/v1/searchroom/productions/${p.id}/return`)
      .send({ condition: 'damaged', notes: 'Torn corner on folio 3' });
    await attendant.post(`/api/v1/searchroom/visits/${visit.body.data.id}/sign-out`);
    expect(
      (
        await archivist
          .post(`/api/v1/safeguarding/items/${item.id}/conditions`)
          .send({ condition: 'fragile', notes: 'Repaired' })
      ).status,
    ).toBe(201);

    const summary = await archivist.get(`/api/v1/safeguarding/items/${item.id}`);
    expect(summary.body.data.condition).toBe('fragile');
    expect(summary.body.data.conditions.map((c) => [c.source, c.condition])).toEqual([
      ['inspection', 'fragile'],
      ['return', 'damaged'],
      ['issue', 'fair'],
    ]);
    expect(summary.body.data.seenBy[0].user.id).toBe(searcher.user.id);

    const hist = await head.get('/api/v1/safeguarding/history').query({ itemId: item.id });
    expect(hist.body.data).toHaveLength(1);
    expect(hist.body.data[0]).toMatchObject({ conditionOut: 'fair', conditionIn: 'damaged', visit: { seat: 'B2' } });
    expect((await attendant.get('/api/v1/safeguarding/history')).status).toBe(403);
    const management = await loginAs('management');
    const csv = await management.get('/api/v1/safeguarding/history').query({ itemId: item.id, format: 'csv' });
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(item.archivalReference);
    expect(csv.text).toContain('Torn corner on folio 3');
  });
});

describe('closing time', () => {
  it('tells the desk once a day about records still out after closing time', async () => {
    const item = await publishedItem(archivist, head);
    const searcher = await searcherWithPass('Late');
    const p = (await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: item.id })).body.data;
    await attendant.post(`/api/v1/searchroom/searchers/${searcher.user.id}/sign-in`).send({});
    await attendant.post(`/api/v1/searchroom/productions/${p.id}/issue`).send({ condition: 'good' });
    await models.Notification.destroy({ where: { eventType: 'searchroom.still_out' } });

    const day = new Date().toISOString().slice(0, 10);
    expect((await closingTimeAlert(new Date(`${day}T10:00:00Z`))).alerted).toBe(false);
    const first = await closingTimeAlert(new Date(`${day}T16:05:00Z`));
    expect(first).toMatchObject({ alerted: true });
    expect(first.out).toBeGreaterThanOrEqual(1);
    expect((await closingTimeAlert(new Date(`${day}T16:10:00Z`))).alerted).toBe(false);
    const told = await models.Notification.findOne({
      where: { eventType: 'searchroom.still_out', userId: attendant.user.id },
    });
    expect(told.title).toMatch(/still out after closing time/);
    await attendant.post(`/api/v1/searchroom/productions/${p.id}/return`).send({ condition: 'good' });
  });
});
