/**
 * Integration tests for digitisation projects and batches, quality review, how batches move items through the
 * archiving workflow, and page-level OCR review.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll } from 'vitest';
import {
  loginAs,
  catalogueItem,
  act,
  pngPage,
  createActiveUser,
  rec,
  testUnitId,
  searcherWithPass,
  uniq,
} from './helpers.js';
import { models } from '../src/database/models/index.js';
import { storeOcrRun } from '../src/services/ocrReview.service.js';

let archivist;
let head;
let head2;
let digitiser;
let admin;

beforeAll(async () => {
  [archivist, head, digitiser, admin] = await Promise.all([
    loginAs('archivist'),
    loginAs('head'),
    loginAs('digitisation'),
    loginAs('admin'),
  ]);
  const second = await createActiveUser('Head2', 'senior_archivist');
  head2 = await loginAs(second.email);
});

const upload = async (client, id) =>
  client.post(`/api/v1/items/${id}/files`).attach('files', await pngPage(), 'page.png');

/**
 * Takes a batch action and fails the test with the response body when it is refused.
 *
 * @param {object} client Logged-in client.
 * @param {string} id Batch identifier.
 * @param {string} action The action.
 * @param {string} [reason] Explanation.
 * @returns {Promise<object>} The batch's new status.
 */
async function batchAct(client, id, action, reason) {
  const res = await client.post(`/api/v1/digitisation/batches/${id}/transition`).send({ action, reason });
  if (res.status !== 200) throw new Error(`${action} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

/**
 * Creates an approved project with a planned batch operated by the Digitisation Officer.
 *
 * @returns {Promise<{ project: object, batch: object }>}
 */
async function plannedBatch() {
  const p = await head
    .post('/api/v1/digitisation/projects')
    .send({ title: 'Pamphlets of the 1950s', unitId: await testUnitId() });
  expect(p.status).toBe(201);
  expect(
    (await head2.post(`/api/v1/digitisation/projects/${p.body.data.id}/status`).send({ status: 'approved' })).status,
  ).toBe(200);
  const b = await head
    .post(`/api/v1/digitisation/projects/${p.body.data.id}/batches`)
    .send({ operatorId: digitiser.user.id, resolutionDpi: 400, ocrLanguage: 'eng' });
  expect(b.status).toBe(201);
  return { project: p.body.data, batch: b.body.data };
}

const entriesOf = async (batchId) => (await head.get(`/api/v1/digitisation/batches/${batchId}`)).body.data.items;

describe('digitisation projects', () => {
  it('gives projects a code, needs a different person to approve, and plans batches only once approved', async () => {
    expect((await archivist.post('/api/v1/digitisation/projects').send({ title: 'Not allowed' })).status).toBe(403);
    const p = await head
      .post('/api/v1/digitisation/projects')
      .send({ title: 'Photograph albums', priority: 'high', unitId: await testUnitId() });
    expect(p.status).toBe(201);
    expect(p.body.data.code).toMatch(/^DP\/\d{4}\/\d{4}$/);
    expect((await head.post(`/api/v1/digitisation/projects/${p.body.data.id}/batches`).send({})).status).toBe(400);
    const own = await head.post(`/api/v1/digitisation/projects/${p.body.data.id}/status`).send({ status: 'approved' });
    expect(own.status).toBe(403);
    expect(
      (await head2.post(`/api/v1/digitisation/projects/${p.body.data.id}/status`).send({ status: 'approved' })).status,
    ).toBe(200);
    const b = await head
      .post(`/api/v1/digitisation/projects/${p.body.data.id}/batches`)
      .send({ operatorId: digitiser.user.id });
    expect(b.status).toBe(201);
    expect(b.body.data.batchNumber).toMatch(/^DB\/\d{4}\/\d{4}$/);
    const shown = await head.get(`/api/v1/digitisation/projects/${p.body.data.id}`);
    expect(shown.body.data.status).toBe('active');
    expect(shown.body.data.batches).toHaveLength(1);
  });

  it('refuses an operator who cannot capture', async () => {
    const { project } = await plannedBatch();
    const res = await head
      .post(`/api/v1/digitisation/projects/${project.id}/batches`)
      .send({ operatorId: admin.user.id });
    expect(res.status).toBe(400);
  });

  it('keeps the Administrator out of digitisation', async () => {
    expect((await admin.get('/api/v1/digitisation/projects')).status).toBe(403);
    expect((await admin.get('/api/v1/ocr/queue')).status).toBe(403);
  });
});

describe('digitisation batches', () => {
  it('drives its items from capture through quality review to approval or back to cataloguing', async () => {
    const { batch } = await plannedBatch();
    const complete = await catalogueItem(archivist);
    const incomplete = (await archivist.post('/api/v1/items').send(await rec({ title: 'Undescribed letter' }))).body
      .data;

    const add = await digitiser
      .post(`/api/v1/digitisation/batches/${batch.id}/items`)
      .send({ items: [{ itemId: complete.id, expectedPages: 1 }, { itemId: incomplete.id }] });
    expect(add.status).toBe(201);

    // The item's own buttons are locked while it is in the batch.
    const detail = (await archivist.get(`/api/v1/items/${complete.id}`)).body.data;
    expect(detail.digitisationBatch.batchNumber).toBe(batch.batchNumber);
    expect(detail.availableActions).not.toContain('submit_for_approval');
    const locked = await archivist
      .post(`/api/v1/items/${complete.id}/transition`)
      .send({ action: 'submit_for_approval' });
    expect(locked.status).toBe(409);

    // An item can be in only one open batch.
    const other = await plannedBatch();
    const twice = await digitiser
      .post(`/api/v1/digitisation/batches/${other.batch.id}/items`)
      .send({ items: [{ itemId: complete.id }] });
    expect(twice.status).toBe(422);

    // Capture.
    await batchAct(digitiser, batch.id, 'start');
    expect((await archivist.get(`/api/v1/items/${complete.id}`)).body.data.status).toBe('digitisation');
    const [e1, e2] = await entriesOf(batch.id);
    expect((await digitiser.post(`/api/v1/digitisation/entries/${e1.id}/captured`).send({})).status).toBe(400);
    expect((await upload(digitiser, complete.id)).status).toBe(201);
    expect((await upload(digitiser, incomplete.id)).status).toBe(201);
    expect(
      (await digitiser.post(`/api/v1/digitisation/entries/${e1.id}/captured`).send({ capturedPages: 1 })).status,
    ).toBe(200);
    expect(
      (await digitiser.post(`/api/v1/digitisation/entries/${e2.id}/captured`).send({ capturedPages: 1 })).status,
    ).toBe(200);
    await batchAct(digitiser, batch.id, 'submit_capture');

    // Scans are fixed while the batch is under review.
    expect((await upload(digitiser, complete.id)).status).toBe(409);
    await batchAct(digitiser, batch.id, 'processing_complete');

    // Quality review: never by the operator, comments needed to fail.
    expect(
      (await digitiser.post(`/api/v1/digitisation/entries/${e1.id}/review`).send({ outcome: 'pass' })).status,
    ).toBe(403);
    expect(
      (await archivist.post(`/api/v1/digitisation/entries/${e1.id}/review`).send({ outcome: 'fail' })).status,
    ).toBe(422);
    const failed = await archivist
      .post(`/api/v1/digitisation/entries/${e1.id}/review`)
      .send({ outcome: 'fail', comments: 'Page is skewed', checks: { orientation: false } });
    expect(failed.status).toBe(200);
    const scan = await models.ItemFile.findOne({ where: { itemId: complete.id } });
    expect(scan.qaStatus).toBe('failed');
    expect(
      (await archivist.post(`/api/v1/digitisation/batches/${batch.id}/transition`).send({ action: 'approve' })).status,
    ).toBe(422);

    // Rework, then pass.
    expect(
      (await archivist.post(`/api/v1/digitisation/batches/${batch.id}/transition`).send({ action: 'request_rework' }))
        .status,
    ).toBe(400);
    await batchAct(archivist, batch.id, 'request_rework', 'Rescan page 1 straight');
    expect((await entriesOf(batch.id))[0].status).toBe('rework');
    await batchAct(digitiser, batch.id, 'start');
    expect(
      (await digitiser.post(`/api/v1/digitisation/entries/${e1.id}/captured`).send({ capturedPages: 1 })).status,
    ).toBe(200);
    await batchAct(digitiser, batch.id, 'submit_capture');
    await batchAct(digitiser, batch.id, 'processing_complete');
    for (const e of [e1, e2])
      expect(
        (await archivist.post(`/api/v1/digitisation/entries/${e.id}/review`).send({ outcome: 'pass' })).status,
      ).toBe(200);
    expect(
      (await digitiser.post(`/api/v1/digitisation/batches/${batch.id}/transition`).send({ action: 'approve' })).status,
    ).toBe(403);
    await batchAct(archivist, batch.id, 'approve');
    expect(
      (await archivist.post(`/api/v1/digitisation/batches/${batch.id}/transition`).send({ action: 'complete' })).status,
    ).toBe(403);
    await batchAct(head, batch.id, 'complete');

    // The complete item goes for approval, sent by the operator, so the Senior Archivist who completed the batch can
    // approve it; the incomplete one goes back to cataloguing.
    const done = (await archivist.get(`/api/v1/items/${complete.id}`)).body.data;
    expect(done.status).toBe('awaiting_approval');
    expect(done.submittedBy.id).toBe(digitiser.user.id);
    expect(done.digitisationBatch).toBeNull();
    expect((await archivist.get(`/api/v1/items/${incomplete.id}`)).body.data.status).toBe('cataloguing');
    const published = await act(head, complete.id, 'approve');
    expect(published.status).toBe('published');
  });

  it('returns its items to cataloguing when it fails, and needs a reason', async () => {
    const { batch } = await plannedBatch();
    const item = await catalogueItem(archivist);
    await digitiser.post(`/api/v1/digitisation/batches/${batch.id}/items`).send({ items: [{ itemId: item.id }] });
    await batchAct(digitiser, batch.id, 'start');
    expect(
      (await head.post(`/api/v1/digitisation/batches/${batch.id}/transition`).send({ action: 'fail' })).status,
    ).toBe(400);
    await batchAct(head, batch.id, 'fail', 'Scanner broke');
    const after = (await archivist.get(`/api/v1/items/${item.id}`)).body.data;
    expect(after.status).toBe('cataloguing');
    expect(after.availableActions).toContain('submit_for_approval');
  });

  it('lets an item be taken out of a batch only before capture starts', async () => {
    const { batch } = await plannedBatch();
    const item = await catalogueItem(archivist);
    await digitiser.post(`/api/v1/digitisation/batches/${batch.id}/items`).send({ items: [{ itemId: item.id }] });
    const [entry] = await entriesOf(batch.id);
    expect((await digitiser.delete(`/api/v1/digitisation/entries/${entry.id}`)).status).toBe(204);
    expect(await entriesOf(batch.id)).toHaveLength(0);
  });

  it('refuses items already sent for approval', async () => {
    const { batch } = await plannedBatch();
    const item = await catalogueItem(archivist);
    await act(archivist, item.id, 'submit_for_approval');
    const res = await digitiser
      .post(`/api/v1/digitisation/batches/${batch.id}/items`)
      .send({ items: [{ itemId: item.id }] });
    expect(res.status).toBe(422);
  });
});

describe('OCR review', () => {
  /**
   * Makes a scan with two OCR pages, the second below the review threshold.
   *
   * @param {object} [overrides] Catalogue fields.
   * @returns {Promise<{ item: object, file: object }>}
   */
  async function scanWithOcr(overrides) {
    const item = await catalogueItem(archivist, overrides);
    await upload(archivist, item.id);
    const file = await models.ItemFile.findOne({ where: { itemId: item.id } });
    await storeOcrRun(file, {
      pages: [
        { text: 'Kwame Nkrumah speaks at Accra', confidence: 92 },
        { text: 'Pan-Afrcan congres', confidence: 41 },
      ],
    });
    await models.ItemFile.update({ ocrStatus: 'succeeded' }, { where: { id: file.id } });
    return { item, file: await models.ItemFile.findByPk(file.id) };
  }

  it('keeps OCR text out of search until approved, keeps every revision and flags weak pages', async () => {
    const { item, file } = await scanWithOcr({ accessLevel: 'open' });
    expect(file.ocrText).toBeNull();

    const queue = await digitiser.get('/api/v1/ocr/queue');
    expect(queue.status).toBe(200);
    expect(queue.body.data.some((f) => f.id === file.id)).toBe(true);

    const shown = (await digitiser.get(`/api/v1/ocr/files/${file.id}`)).body.data;
    expect(shown.pages).toHaveLength(2);
    expect(shown.summary.needsReview).toBe(1);
    const [p1, p2] = shown.pages;

    const fixed = await digitiser
      .put(`/api/v1/ocr/pages/${p2.id}`)
      .send({ text: 'Pan-African congress', note: 'Spelling', approve: true });
    expect(fixed.status).toBe(200);
    let saved = await models.ItemFile.findByPk(file.id);
    expect(saved.ocrText).toBe('Pan-African congress');
    expect(saved.ocrCheckedAt).toBeNull();

    const revisions = (await digitiser.get(`/api/v1/ocr/pages/${p2.id}/revisions`)).body.data;
    expect(revisions.map((r) => r.revision)).toEqual([2, 1]);
    expect(revisions[1].text).toBe('Pan-Afrcan congres');

    expect((await digitiser.post(`/api/v1/ocr/files/${file.id}/approve`).send({ pageIds: [p1.id] })).status).toBe(200);
    saved = await models.ItemFile.findByPk(file.id);
    expect(saved.ocrText).toContain('Kwame Nkrumah');
    expect(saved.ocrCheckedAt).toBeTruthy();

    // The public sees the approved text once the item is published.
    await act(archivist, item.id, 'submit_for_approval');
    await act(head, item.id, 'approve');
    const text = await (await searcherWithPass('OcrReader')).get(`/api/v1/public/files/${file.id}/text`);
    expect(text.body.data.text).toContain('Pan-African congress');
  });

  it('counts only pages newly approved, and leaves approved pages alone', async () => {
    const { file } = await scanWithOcr();
    const all = await digitiser.post(`/api/v1/ocr/files/${file.id}/approve`).send({});
    expect(all.body.data.approved).toBe(2);
    const again = await digitiser.post(`/api/v1/ocr/files/${file.id}/approve`).send({});
    expect(again.body.data.approved).toBe(0);
  });

  it('records an OCR reading interrupted by a restart, so OCR can be run again', async () => {
    const { resumeUnfinished } = await import('../src/services/processing.service.js');
    const { file } = await scanWithOcr();
    await models.ItemFile.update({ ocrStatus: 'running' }, { where: { id: file.id } });
    expect((await digitiser.post(`/api/v1/ocr/files/${file.id}/rerun`).send({})).status).toBe(409);
    await resumeUnfinished();
    const after = await models.ItemFile.findByPk(file.id);
    expect(after.ocrStatus).toBe('failed');
    expect(after.processingError).toMatch(/interrupted/);
    expect((await digitiser.post(`/api/v1/ocr/files/${file.id}/rerun`).send({})).status).toBe(202);
  });

  it('starts a new run when OCR is redone and keeps the old pages read-only', async () => {
    const { file } = await scanWithOcr();
    const [oldPage] = (await digitiser.get(`/api/v1/ocr/files/${file.id}`)).body.data.pages;
    await storeOcrRun(file, { pages: [{ text: 'Second reading', confidence: 99 }] });
    const shown = (await digitiser.get(`/api/v1/ocr/files/${file.id}`)).body.data;
    expect(shown.pages).toHaveLength(1);
    expect(shown.runs.map((r) => Number(r.run))).toEqual([2, 1]);
    expect((await digitiser.put(`/api/v1/ocr/pages/${oldPage.id}`).send({ text: 'x' })).status).toBe(400);
  });
});

describe('project and batch status changes leave a record', () => {
  it('records the project becoming active when its first batch is planned', async () => {
    const { project } = await plannedBatch();
    const events = await models.AuditEvent.findAll({
      where: { resourceType: 'DigitisationProject', resourceId: project.id, action: 'digitisation.project_active' },
    });
    expect(events).toHaveLength(1);
    expect(events[0].reason).toMatch(/^First batch planned \(DB\//);
  });

  it('lists the statuses the viewer may move a project to', async () => {
    const p = await head.post('/api/v1/digitisation/projects').send({ title: 'Maps', unitId: await testUnitId() });
    const own = await head.get(`/api/v1/digitisation/projects/${p.body.data.id}`);
    expect(own.body.data.availableStatuses).toEqual(['cancelled']);
    const other = await head2.get(`/api/v1/digitisation/projects/${p.body.data.id}`);
    expect(other.body.data.availableStatuses).toEqual(['approved', 'cancelled']);
    expect(
      (await digitiser.get(`/api/v1/digitisation/projects/${p.body.data.id}`)).body.data.availableStatuses,
    ).toEqual([]);
  });

  it("closes a cancelled project's planned batches with an entry in each batch's history", async () => {
    const { project, batch } = await plannedBatch();
    const res = await head
      .post(`/api/v1/digitisation/projects/${project.id}/status`)
      .send({ status: 'cancelled', reason: 'Funding withdrawn' });
    expect(res.status).toBe(200);
    const shown = (await head.get(`/api/v1/digitisation/batches/${batch.id}`)).body.data;
    expect(shown.status).toBe('failed');
    expect(shown.history[0]).toMatchObject({
      action: 'digitisation.batch_cancelled_with_project',
      before: { status: 'planned' },
      after: { status: 'failed' },
    });
    expect(shown.history[0].reason).toContain('Funding withdrawn');
  });
});

describe('digitising an accession', () => {
  /**
   * Records, approves and makes records from a transfer: three files and one recording.
   *
   * @returns {Promise<{ accession: object, records: object[] }>}
   */
  async function accessionWithRecords() {
    const ktc = await models.DepositingBody.findOne({ where: { name: 'Kumasi Traditional Council' } });
    const made = await archivist.post('/api/v1/accessions').send({
      title: `KTC transfer ${uniq('D')}`,
      method: 'transfer',
      depositingBodyId: ktc.id,
      receivedDate: '2026-12-01',
      authority: 'Letter KTC/ADM/14',
      extent: '1 box',
      physicalCondition: 'Dry',
      dateRange: '1950-1955',
    });
    const id = made.body.data.id;
    const saved = await archivist.put(`/api/v1/accessions/${id}/lines`).send({
      lines: ['Land file', 'Court returns', 'Minutes', 'Arbitration recording'].map((description, i) => ({
        description,
        boxNumber: String(i + 1),
        quantity: 1,
      })),
    });
    const lines = saved.body.data.lines;
    await archivist.post(`/api/v1/accessions/${id}/actions`).send({ action: 'submit' });
    await head.post(`/api/v1/accessions/${id}/actions`).send({ action: 'approve' });
    const unitId = await testUnitId();
    const files = await archivist
      .post(`/api/v1/accessions/${id}/records`)
      .send({ lineIds: lines.slice(0, 3).map((l) => l.id), unitId, itemType: 'file', numbered: false });
    expect(files.status).toBe(201);
    const av = await archivist
      .post(`/api/v1/accessions/${id}/records`)
      .send({ lineIds: [lines[3].id], unitId, itemType: 'recording', numbered: false });
    expect(av.status).toBe(201);
    return { accession: saved.body.data, records: [...files.body.data, ...av.body.data] };
  }

  it("adds an accession's ready records to a batch and lists the rest with the reason", async () => {
    const { accession, records } = await accessionWithRecords();
    // One record has already gone for approval, so it cannot be digitised in a batch.
    await models.Item.update({ status: 'awaiting_approval' }, { where: { id: records[2].id } });
    const { batch } = await plannedBatch();

    // The batch's operator can find the accession and add its records, without access to accessions themselves.
    expect((await digitiser.get(`/api/v1/accessions/${accession.id}`)).status).toBe(403);
    const picks = await digitiser.get('/api/v1/accessions/with-records');
    expect(picks.body.data.find((x) => x.id === accession.id)).toMatchObject({ number: accession.number });
    const res = await digitiser
      .post(`/api/v1/digitisation/batches/${batch.id}/items/from-accession`)
      .send({ accessionId: accession.id });
    expect(res.status).toBe(200);
    expect(res.body.data.added.map((r) => r.id)).toEqual([records[0].id, records[1].id]);
    const why = Object.fromEntries(res.body.data.skipped.map((r) => [r.id, r.reason]));
    expect(why[records[2].id]).toMatch(/awaiting approval/);
    expect(why[records[3].id]).toMatch(/recording/);
    expect((await entriesOf(batch.id)).map((e) => e.itemId)).toEqual([records[0].id, records[1].id]);
    const event = await models.ItemEvent.findOne({ where: { itemId: records[0].id, action: 'added_to_batch' } });
    expect(event.note).toContain(accession.number);

    // Adding again changes nothing: both are already in the batch.
    const again = await head
      .post(`/api/v1/digitisation/batches/${batch.id}/items/from-accession`)
      .send({ accessionId: accession.id });
    expect(again.body.data.added).toEqual([]);
    expect(again.body.data.skipped.find((r) => r.id === records[0].id).reason).toMatch(/already in this batch/);

    // The accession page shows where each record stands, and the records list filters by accession.
    const page = (await archivist.get(`/api/v1/accessions/${accession.id}`)).body.data.digitisation;
    expect(page.records[records[0].id]).toMatchObject({ stage: 'in_batch', batch: { id: batch.id } });
    expect(page.records[records[3].id].stage).toBe('recording');
    expect(page.counts).toMatchObject({ in_batch: 2, recording: 1 });
    const list = await archivist.get(`/api/v1/items?accessionId=${accession.id}&pageSize=50`);
    expect(list.body.data.map((r) => r.id).sort()).toEqual(records.map((r) => r.id).sort());

    const unknown = await head
      .post(`/api/v1/digitisation/batches/${batch.id}/items/from-accession`)
      .send({ accessionId: '00000000-0000-4000-8000-000000000000' });
    expect(unknown.status).toBe(404);
  });
});
