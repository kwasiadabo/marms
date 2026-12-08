/**
 * Integration tests for accessions: the depositing bodies, recording a transfer for a depositing body with its lines
 * and supporting documents, the checks before submission, the Senior Archivist's decision (line by line, never on an
 * accession they recorded, never while quarantined), querying back, making numbered records in a class, adding a
 * line to an existing record, closing, and the acknowledgement.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { models } from '../src/database/models/index.js';
import { loginAs, testUnitId, testShelfId, catalogueItem, uniq } from './helpers.js';

let archivist;
let head;
let attendant;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/**
 * Records a complete draft transfer from the Kumasi Traditional Council with the given lines.
 *
 * @param {object} client Who records it.
 * @param {string[]} [lines] Descriptions of the lines.
 * @returns {Promise<object>} The accession.
 */
async function completeDraft(client, lines = ['Stool lands file', 'Native court returns']) {
  const ktc = await models.DepositingBody.findOne({ where: { name: 'Kumasi Traditional Council' } });
  const made = await client.post('/api/v1/accessions').send({
    title: `KTC transfer ${uniq('A')}`,
    method: 'transfer',
    depositingBodyId: ktc.id,
    receivedDate: '2026-12-01',
    authority: 'Letter KTC/ADM/14 of 20 November 2026',
    extent: '2 boxes',
    physicalCondition: 'Dry; some foxing',
    dateRange: '1946-1952',
  });
  expect(made.status).toBe(201);
  const saved = await client
    .put(`/api/v1/accessions/${made.body.data.id}/lines`)
    .send({ lines: lines.map((description, i) => ({ description, boxNumber: String(i + 1), quantity: 1 })) });
  expect(saved.status).toBe(200);
  return saved.body.data;
}

beforeAll(async () => {
  [archivist, head, attendant] = await Promise.all([loginAs('archivist'), loginAs('head'), loginAs('attendant')]);
});

describe('depositing bodies', () => {
  it('are seeded with their record groups, and can be added to', async () => {
    const list = await archivist.get('/api/v1/accessions/bodies');
    expect(list.status).toBe(200);
    const ktc = list.body.data.find((b) => b.name === 'Kumasi Traditional Council');
    expect(ktc.unit.code).toBe('MAG 1');

    const name = `Family of ${uniq('F')}`;
    const added = await archivist.post('/api/v1/accessions/bodies').send({ name, kind: 'family' });
    expect(added.status).toBe(201);
    expect((await archivist.post('/api/v1/accessions/bodies').send({ name, kind: 'family' })).status).toBe(409);
    // The search room does not keep the list.
    expect((await attendant.post('/api/v1/accessions/bodies').send({ name: 'X', kind: 'other' })).status).toBe(403);
  });
});

describe('recording and deciding', () => {
  it('names what is missing before submission, and takes the record group from the depositing body', async () => {
    const made = await archivist.post('/api/v1/accessions').send({
      title: 'Papers of a sub-chief',
      method: 'donation',
      donorName: 'Opanin Kwame Mensah',
    });
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ status: 'draft', editable: true });
    expect(made.body.data.number).toMatch(/^ACC\/\d{4}\/\d{4}$/);
    expect(made.body.data.missing.map((m) => m.key)).toEqual([
      'receivedDate',
      'authority',
      'extent',
      'physicalCondition',
      'lines',
    ]);
    const submit = await archivist.post(`/api/v1/accessions/${made.body.data.id}/actions`).send({ action: 'submit' });
    expect(submit.status).toBe(422);
    expect(submit.body.error.details.map((d) => d.path)).toContain('authority');

    const draft = await completeDraft(archivist);
    expect(draft.unit.code).toBe('MAG 1');
    expect(draft.missing).toEqual([]);
    expect(draft.lines.map((l) => l.lineNumber)).toEqual([1, 2]);
  });

  it('keeps supporting documents and refuses other files', async () => {
    const a = await completeDraft(archivist);
    const up = await archivist
      .post(`/api/v1/accessions/${a.id}/documents`)
      .field('documentType', 'transfer_letter')
      .attach('files', PDF, 'transfer-letter.pdf');
    expect(up.status).toBe(201);
    expect(up.body.data[0]).toMatchObject({ documentType: 'transfer_letter', mediaType: 'application/pdf' });
    expect(up.body.data[0].storageKey).toBeUndefined();

    const bad = await archivist
      .post(`/api/v1/accessions/${a.id}/documents`)
      .attach('files', Buffer.from('MZ not a document'), 'list.pdf');
    expect(bad.status).toBe(400);

    const doc = await head.get(`/api/v1/accessions/${a.id}/documents/${up.body.data[0].id}`);
    expect(doc.status).toBe(200);
    expect(doc.headers['content-disposition']).toMatch(/attachment/);
  });

  it('is decided by someone else, line by line, and not while in quarantine', async () => {
    const a = await completeDraft(head, ['Court docket 1946', 'Torn minute book']);
    expect((await head.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'submit' })).status).toBe(200);
    // The Senior Archivist recorded it, so cannot decide on it.
    const own = await head.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'approve' });
    expect(own.status).toBe(403);

    const b = await completeDraft(archivist, ['Court docket 1947', 'Damp correspondence', 'Rent book']);
    const sub = await archivist.post(`/api/v1/accessions/${b.id}/actions`).send({ action: 'submit' });
    expect(sub.body.data).toMatchObject({ status: 'submitted', editable: false });
    // The archivist cannot approve, and the change is refused while it is submitted.
    expect((await archivist.post(`/api/v1/accessions/${b.id}/actions`).send({ action: 'approve' })).status).toBe(403);
    expect((await archivist.patch(`/api/v1/accessions/${b.id}`).send({ title: 'X', version: 0 })).status).toBe(403);
    const seen = await head.get(`/api/v1/accessions/${b.id}`);
    expect(seen.body.data.actions).toEqual(['approve', 'query', 'reject']);
    const note = await models.Notification.findOne({
      where: { eventType: 'accession.submitted', entityId: b.id },
    });
    expect(note).toBeTruthy();

    await head.post(`/api/v1/accessions/${b.id}/quarantine`).send({ quarantine: true, reason: 'Mould on box 2' });
    const blocked = await head.post(`/api/v1/accessions/${b.id}/actions`).send({ action: 'approve' });
    expect(blocked.status).toBe(409);
    await head.post(`/api/v1/accessions/${b.id}/quarantine`).send({ quarantine: false });

    // Rejecting every line is refused: reject the accession instead.
    const none = await head.post(`/api/v1/accessions/${b.id}/actions`).send({
      action: 'approve',
      decisions: b.lines.map((l) => ({ lineId: l.id, status: 'rejected' })),
    });
    expect(none.status).toBe(400);

    const ok = await head.post(`/api/v1/accessions/${b.id}/actions`).send({
      action: 'approve',
      note: 'Box 2 to the conservator first',
      decisions: [{ lineId: b.lines[1].id, status: 'rejected' }],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('approved');
    expect(ok.body.data.lines.map((l) => l.status)).toEqual(['accepted', 'rejected', 'accepted']);
    expect(ok.body.data.counts).toMatchObject({ accepted: 2, rejected: 1, unarranged: 2 });
    expect(
      await models.Notification.count({ where: { eventType: 'accession.decided', entityId: b.id } }),
    ).toBeGreaterThan(0);
  });

  it('can be queried back, corrected and resubmitted, or recalled', async () => {
    const a = await completeDraft(archivist);
    await archivist.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'submit' });
    expect((await head.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'query' })).status).toBe(422);
    const q = await head
      .post(`/api/v1/accessions/${a.id}/actions`)
      .send({ action: 'query', note: 'Give the minute number' });
    expect(q.body.data).toMatchObject({ status: 'queried', decisionNote: 'Give the minute number' });
    const fixed = await archivist
      .patch(`/api/v1/accessions/${a.id}`)
      .send({ authority: 'KTC minute 12/2026', version: q.body.data.version });
    expect(fixed.status).toBe(200);
    expect((await archivist.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'submit' })).status).toBe(200);
    const back = await archivist.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'recall' });
    expect(back.body.data).toMatchObject({ status: 'draft', editable: true });
  });
});

describe('after approval', () => {
  it('makes numbered records in a class, links a line to an existing record, closes, and prints the acknowledgement', async () => {
    const unitId = await testUnitId();
    const cls = await models.RecordClass.create({ unitId, code: uniq('C'), title: 'Test class for accessions' });
    const a = await completeDraft(archivist, ['Stool lands file', 'Native court returns', 'More stool lands papers']);
    expect((await archivist.get(`/api/v1/accessions/${a.id}/receipt`)).status).toBe(409);
    await archivist.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'submit' });
    await head.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'approve' });

    const made = await archivist.post(`/api/v1/accessions/${a.id}/records`).send({
      lineIds: [a.lines[0].id, a.lines[1].id],
      unitId,
      classId: cls.id,
      shelfId: await testShelfId(),
      itemType: 'file',
    });
    expect(made.status).toBe(201);
    expect(made.body.data.map((r) => r.archivalReference)).toEqual([
      `MAG 1/${cls.code.toUpperCase()}/1`,
      `MAG 1/${cls.code.toUpperCase()}/2`,
    ]);
    const again = await archivist.post(`/api/v1/accessions/${a.id}/records`).send({
      lineIds: [a.lines[0].id],
      unitId,
      itemType: 'file',
      numbered: false,
    });
    expect(again.status).toBe(409);

    const record = await archivist.get(`/api/v1/items/${made.body.data[0].id}`);
    expect(record.body.data).toMatchObject({
      title: 'Stool lands file',
      status: 'registered',
      acquisitionMethod: 'transfer',
      acquiredFrom: 'Kumasi Traditional Council',
      acquisitionDate: '2026-12-01',
      dateExpression: '1946-1952',
      yearStart: 1946,
      yearEnd: 1952,
      accession: { id: a.id, number: a.number },
    });

    const close = await archivist.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'close' });
    expect(close.status).toBe(409);
    const existing = await catalogueItem(archivist);
    const linked = await archivist
      .put(`/api/v1/accessions/${a.id}/lines/${a.lines[2].id}/record`)
      .send({ itemId: existing.id });
    expect(linked.body.data.counts.unarranged).toBe(0);
    expect(linked.body.data.actions).toContain('close');
    // A line made into its own record cannot be unlinked.
    const unlink = await archivist
      .put(`/api/v1/accessions/${a.id}/lines/${a.lines[0].id}/record`)
      .send({ itemId: null });
    expect(unlink.status).toBe(409);
    const closed = await archivist.post(`/api/v1/accessions/${a.id}/actions`).send({ action: 'close' });
    expect(closed.body.data.status).toBe('closed');

    const receipt = await archivist.get(`/api/v1/accessions/${a.id}/receipt`);
    expect(receipt.status).toBe(200);
    expect(receipt.body.data.lines).toHaveLength(3);
    expect(receipt.body.data.receiptIssuedAt).toBeTruthy();
    expect(receipt.body.data.depositingBody.name).toBe('Kumasi Traditional Council');

    const list = await head.get('/api/v1/accessions').query({ q: a.number });
    expect(list.body.data[0]).toMatchObject({ id: a.id, status: 'closed', lineCount: 3 });
    expect(list.body.meta.statusCounts.closed).toBe(1);
    // Closed accessions are not "in hand".
    const inHand = await head.get('/api/v1/accessions').query({ q: a.number, status: 'open' });
    expect(inHand.body.data).toHaveLength(0);
  });
});
