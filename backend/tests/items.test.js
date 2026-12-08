/**
 * Integration tests for the archiving workflow: registration and reference codes, cataloguing with version checks,
 * required fields, digitisation, approval by a different person, returning, withdrawing, scan uploads and who may do
 * what at each stage.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll } from 'vitest';
import {
  loginAs,
  catalogueItem,
  act,
  publishedItem,
  pngPage,
  createActiveUser,
  anon,
  COMPLETE,
  rec,
} from './helpers.js';
import { models } from '../src/database/models/index.js';

let archivist;
let head;
let digitiser;

beforeAll(async () => {
  [archivist, head, digitiser] = await Promise.all([loginAs('archivist'), loginAs('head'), loginAs('digitisation')]);
});

/**
 * Uploads one generated page image to an item.
 *
 * @param {object} client Logged-in client.
 * @param {string} id Identifier of the item.
 * @returns {Promise<object>} The response.
 */
const upload = async (client, id) =>
  client.post(`/api/v1/items/${id}/files`).attach('files', await pngPage(), 'page.png');

describe('registering and cataloguing', () => {
  it('registers an item with the next reference code and records it in the history', async () => {
    const res = await archivist.post('/api/v1/items').send(await rec({ title: 'Registered pamphlet' }));
    expect(res.status).toBe(201);
    expect(res.body.data.referenceCode).toMatch(/^MA\/\d{4}\/\d{4}$/);
    expect(res.body.data.status).toBe('registered');
    expect(res.body.data.events.map((e) => e.action)).toContain('registered');
    const next = await archivist.post('/api/v1/items').send(await rec({ title: 'Another' }));
    const n = (code) => Number(code.split('/')[2]);
    expect(n(next.body.data.referenceCode)).toBe(n(res.body.data.referenceCode) + 1);
  });

  it('moves to cataloguing on the first save and refuses a save based on an old version', async () => {
    const reg = await archivist.post('/api/v1/items').send(await rec({ title: 'Versioned' }));
    const first = await archivist
      .patch(`/api/v1/items/${reg.body.data.id}`)
      .send({ version: reg.body.data.version, extent: '1 vol' });
    expect(first.status).toBe(200);
    expect(first.body.data.status).toBe('cataloguing');
    const stale = await archivist
      .patch(`/api/v1/items/${reg.body.data.id}`)
      .send({ version: reg.body.data.version, extent: '2 vols' });
    expect(stale.status).toBe(409);
  });

  it('refuses an end year before the start year', async () => {
    const res = await archivist
      .post('/api/v1/items')
      .send(await rec({ title: 'Bad years', yearStart: 1970, yearEnd: 1960 }));
    expect(res.status).toBe(422);
  });

  it('lists the missing required fields and refuses to send an incomplete item for approval', async () => {
    const reg = await archivist.post('/api/v1/items').send(await rec({ title: 'Incomplete' }));
    expect(reg.body.data.missing.map((m) => m.field)).toEqual(
      expect.arrayContaining(['archivalReference', 'dates', 'shelfId']),
    );
    const res = await archivist
      .post(`/api/v1/items/${reg.body.data.id}/transition`)
      .send({ action: 'submit_for_approval' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Complete the description first/);
  });

  it('does not let the Digitisation Officer catalogue, register or approve', async () => {
    const item = await catalogueItem(archivist);
    expect(
      (await digitiser.patch(`/api/v1/items/${item.id}`).send({ version: item.version, extent: 'x' })).status,
    ).toBe(403);
    expect((await digitiser.post('/api/v1/items').send(await rec({ title: 'No' }))).status).toBe(403);
    expect(
      (await digitiser.post(`/api/v1/items/${item.id}/transition`).send({ action: 'submit_for_approval' })).status,
    ).toBe(403);
  });
});

describe('approval', () => {
  it('lets the Senior Archivist approve, and publishes the item', async () => {
    const item = await catalogueItem(archivist);
    const sent = await act(archivist, item.id, 'submit_for_approval');
    expect(sent.status).toBe('awaiting_approval');
    const notified = await models.Notification.findOne({
      where: { entityId: item.id, eventType: 'item.awaiting_approval' },
    });
    expect(notified).not.toBeNull();
    const approved = await act(head, item.id, 'approve');
    expect(approved.status).toBe('published');
    expect(approved.approvedBy.id).toBe(head.user.id);
    expect((await anon().get(`/api/v1/public/items/${item.id}`)).status).toBe(200);
  });

  it('does not let the person who sent an item for approval approve it', async () => {
    const item = await catalogueItem(head);
    await act(head, item.id, 'submit_for_approval');
    const res = await head.post(`/api/v1/items/${item.id}/transition`).send({ action: 'approve' });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/Another person/);
    const second = await createActiveUser('head2', 'senior_archivist');
    const other = await loginAs(second.email);
    expect((await act(other, item.id, 'approve')).status).toBe('published');
  });

  it('returns an item with a required note, back to cataloguing, and tells the cataloguer', async () => {
    const item = await catalogueItem(archivist);
    await act(archivist, item.id, 'submit_for_approval');
    expect((await head.post(`/api/v1/items/${item.id}/transition`).send({ action: 'return' })).status).toBe(400);
    const returned = await act(head, item.id, 'return', 'Please check the date');
    expect(returned.status).toBe('cataloguing');
    expect(returned.returnNote).toBe('Please check the date');
    const note = await models.Notification.findOne({
      where: { entityId: item.id, eventType: 'item.returned', userId: archivist.user.id },
    });
    expect(note).not.toBeNull();
  });

  it('lets only an approver correct a published item, and records the correction', async () => {
    const item = await publishedItem(archivist, head);
    expect(
      (await archivist.patch(`/api/v1/items/${item.id}`).send({ version: item.version, extent: '2 vols' })).status,
    ).toBe(403);
    const fixed = await head.patch(`/api/v1/items/${item.id}`).send({ version: item.version, extent: '2 vols' });
    expect(fixed.status).toBe(200);
    expect(fixed.body.data.events.map((e) => e.action)).toContain('published_item_corrected');
  });

  it('withdraws a published item with a reason, taking it off the portal, and can reopen it', async () => {
    const item = await publishedItem(archivist, head);
    expect((await head.post(`/api/v1/items/${item.id}/transition`).send({ action: 'withdraw' })).status).toBe(400);
    expect((await act(head, item.id, 'withdraw', 'Rights question')).status).toBe('withdrawn');
    expect((await anon().get(`/api/v1/public/items/${item.id}`)).status).toBe(404);
    expect((await act(archivist, item.id, 'reopen')).status).toBe('cataloguing');
  });

  it('refuses actions that do not apply at the current stage', async () => {
    const item = await catalogueItem(archivist);
    const res = await head.post(`/api/v1/items/${item.id}/transition`).send({ action: 'approve' });
    expect(res.status).toBe(409);
  });
});

describe('digitisation and scans', () => {
  it('sends an item to the Digitisation Officers, who scan it and finish; a complete item then goes for approval', async () => {
    const item = await catalogueItem(archivist);
    const sent = await act(archivist, item.id, 'send_to_digitisation');
    expect(sent.status).toBe('digitisation');
    expect(
      await models.Notification.count({
        where: { entityId: item.id, eventType: 'item.sent_to_digitisation', userId: digitiser.user.id },
      }),
    ).toBe(1);
    const early = await digitiser.post(`/api/v1/items/${item.id}/transition`).send({ action: 'finish_digitisation' });
    expect(early.status).toBe(400);
    const up = await upload(digitiser, item.id);
    expect(up.status).toBe(201);
    const detail = await digitiser.get(`/api/v1/items/${item.id}`);
    expect(detail.body.data.files[0]).toMatchObject({ status: 'ready', malwareStatus: 'skipped' });
    expect((await act(digitiser, item.id, 'finish_digitisation')).status).toBe('awaiting_approval');
  });

  it('sends an item whose catalogue is incomplete back to cataloguing when digitisation finishes', async () => {
    const reg = await archivist.post('/api/v1/items').send(await rec({ title: 'Scan first' }));
    await act(archivist, reg.body.data.id, 'send_to_digitisation');
    await upload(digitiser, reg.body.data.id);
    const done = await act(digitiser, reg.body.data.id, 'finish_digitisation');
    expect(done.status).toBe('cataloguing');
    expect(done.events[0].note).toMatch(/Catalogue incomplete/);
  });

  it('accepts only images and PDFs, identified by content rather than name', async () => {
    const item = await catalogueItem(archivist);
    const res = await archivist
      .post(`/api/v1/items/${item.id}/files`)
      .attach('files', Buffer.from('just text, not an image'), 'fake.png');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/not an accepted file type/);
  });

  it('does not allow scans to change once the item has gone for approval', async () => {
    const item = await catalogueItem(archivist);
    await act(archivist, item.id, 'submit_for_approval');
    expect((await upload(archivist, item.id)).status).toBe(409);
  });

  it('serves the scan to staff, keeps it from the public unless the item is open, and saves its label', async () => {
    const item = await catalogueItem(archivist, { accessLevel: 'restricted' });
    await upload(archivist, item.id);
    const file = (await archivist.get(`/api/v1/items/${item.id}`)).body.data.files[0];
    const view = await archivist.get(`/api/v1/items/${item.id}/files/${file.id}/view`);
    expect(view.status).toBe(200);
    expect(view.headers['content-type']).toBe('image/jpeg');
    expect(view.headers['x-content-type-options']).toBe('nosniff');
    const labelled = await digitiser.patch(`/api/v1/items/${item.id}/files/${file.id}`).send({ label: 'Cover' });
    expect(labelled.status).toBe(200);
    expect(labelled.body.data.label).toBe('Cover');
    // OCR text is no longer edited here: it is reviewed page by page under /ocr.
    const ocrEdit = await digitiser.patch(`/api/v1/items/${item.id}/files/${file.id}`).send({ ocrText: 'x' });
    expect(ocrEdit.status).toBe(422);
    await act(archivist, item.id, 'submit_for_approval');
    await act(head, item.id, 'approve');
    const pub = await anon().get(`/api/v1/public/items/${item.id}`);
    expect(pub.body.data.scanCount).toBe(1);
    expect(pub.body.data.files).toEqual([]);
    expect(pub.body.data.imagesReason).toBe('sign_in');
    expect((await anon().get(`/api/v1/public/files/${file.id}/view`)).status).toBe(403);
  });

  it('refuses approval while a scan has failed processing', async () => {
    const item = await catalogueItem(archivist);
    await upload(archivist, item.id);
    const file = (await archivist.get(`/api/v1/items/${item.id}`)).body.data.files[0];
    await models.ItemFile.update({ status: 'failed', processingError: 'test' }, { where: { id: file.id } });
    await act(archivist, item.id, 'submit_for_approval');
    const res = await head.post(`/api/v1/items/${item.id}/transition`).send({ action: 'approve' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/failed processing/);
  });

  it('removes and reorders scans before approval', async () => {
    const item = await catalogueItem(archivist);
    await upload(archivist, item.id);
    await upload(archivist, item.id);
    const files = (await archivist.get(`/api/v1/items/${item.id}`)).body.data.files;
    const reordered = await archivist
      .put(`/api/v1/items/${item.id}/files/order`)
      .send({ fileIds: [files[1].id, files[0].id] });
    expect(reordered.status).toBe(200);
    const after = (await archivist.get(`/api/v1/items/${item.id}`)).body.data.files;
    expect(after[0].id).toBe(files[1].id);
    expect((await archivist.delete(`/api/v1/items/${item.id}/files/${files[0].id}`)).status).toBe(200);
    expect((await archivist.get(`/api/v1/items/${item.id}`)).body.data.files).toHaveLength(1);
  });
});

describe('staff lists', () => {
  it('searches items and counts them per status', async () => {
    const item = await catalogueItem(archivist, { ...COMPLETE, creator: 'Unique Creator Zebedee' });
    const res = await archivist.get('/api/v1/items?q=zebedee');
    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => r.id)).toContain(item.id);
    expect(res.body.meta.statusCounts.cataloguing).toBeGreaterThan(0);
  });

  it('is closed to members of the public', async () => {
    const member = await loginAs('searcher');
    expect((await member.get('/api/v1/items')).status).toBe(403);
  });
});
