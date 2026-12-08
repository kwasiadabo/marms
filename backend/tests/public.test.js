/**
 * Integration tests for the public portal: what is visible at each access level, search across catalogue fields and
 * OCR text, and that internal details never reach the public.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { anon, loginAs, catalogueItem, publishedItem, act, pngPage, uniq, searcherWithPass } from './helpers.js';
import { models } from '../src/database/models/index.js';

let archivist;
let head;

beforeAll(async () => {
  [archivist, head] = await Promise.all([loginAs('archivist'), loginAs('head')]);
});

/**
 * Publishes an item with one uploaded scan whose OCR text is set to the given words.
 *
 * @param {string} accessLevel Access level of the item.
 * @param {string} ocrText Text to store as the scan's OCR.
 * @returns {Promise<{ item: object, fileId: string }>}
 */
async function publishedWithScan(accessLevel, ocrText) {
  const item = await catalogueItem(archivist, {
    accessLevel,
    internalNotes: 'Donor asked for anonymity',
    acquiredFrom: 'Secret donor',
  });
  await archivist.post(`/api/v1/items/${item.id}/files`).attach('files', await pngPage(), 'page.png');
  const fileId = (await archivist.get(`/api/v1/items/${item.id}`)).body.data.files[0].id;
  await models.ItemFile.update({ ocrText, ocrStatus: 'succeeded' }, { where: { id: fileId } });
  await act(archivist, item.id, 'submit_for_approval');
  return { item: await act(head, item.id, 'approve'), fileId };
}

describe('visibility', () => {
  it('describes an open record to anyone, but shows its images only to a searcher with a valid pass', async () => {
    const { item, fileId } = await publishedWithScan('open', 'some text');
    const res = await anon().get(`/api/v1/public/items/${item.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ scanCount: 1, files: [], imagesAvailable: false, imagesReason: 'sign_in' });
    for (const hidden of ['internalNotes', 'acquiredFrom', 'shelfId', 'shelf', 'acquisitionNote', 'registeredById'])
      expect(res.body.data).not.toHaveProperty(hidden);
    expect((await anon().get(`/api/v1/public/files/${fileId}/view`)).status).toBe(403);
    expect((await anon().get(`/api/v1/public/files/${fileId}/thumbnail`)).status).toBe(403);

    // Signed in without a pass: still no images.
    const noPass = await loginAs('searcher');
    expect((await noPass.get(`/api/v1/public/items/${item.id}`)).body.data.imagesReason).toBe('ticket');

    const searcher = await searcherWithPass();
    const seen = await searcher.get(`/api/v1/public/items/${item.id}`);
    expect(seen.body.data.imagesAvailable).toBe(true);
    expect(seen.body.data.files.map((f) => f.id)).toEqual([fileId]);
    expect((await searcher.get(`/api/v1/public/files/${fileId}/view`)).status).toBe(200);
    expect((await searcher.get(`/api/v1/public/files/${fileId}/thumbnail`)).status).toBe(200);
  });

  it('hides staff-only items and items not yet published', async () => {
    const staffOnly = await publishedItem(archivist, head, { accessLevel: 'staff_only' });
    expect((await anon().get(`/api/v1/public/items/${staffOnly.id}`)).status).toBe(404);
    const draft = await catalogueItem(archivist);
    expect((await anon().get(`/api/v1/public/items/${draft.id}`)).status).toBe(404);
  });

  it('never serves the original file publicly', async () => {
    const { fileId } = await publishedWithScan('open', 'x');
    expect((await anon().get(`/api/v1/public/files/${fileId}/original`)).status).toBe(422);
  });
});

describe('search', () => {
  it('finds items by words in any order across catalogue fields', async () => {
    const word = uniq('Kwame').toLowerCase();
    const item = await publishedItem(archivist, head, {
      creator: `${word} Author`,
      description: 'Pan-African congress papers',
    });
    const res = await anon().get(`/api/v1/public/items?q=${encodeURIComponent(`congress ${word}`)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((r) => r.id)).toContain(item.id);
    expect(res.body.meta.typeCounts.file).toBeGreaterThan(0);
  });

  it('finds words inside the OCR text of open scans only', async () => {
    const word = uniq('ocrword').toLowerCase();
    const open = await publishedWithScan('open', `the minutes mention ${word} twice`);
    const closed = await publishedWithScan('restricted', `also mentions ${word}`);
    const ids = (await anon().get(`/api/v1/public/items?q=${word}`)).body.data.map((r) => r.id);
    expect(ids).toContain(open.item.id);
    expect(ids).not.toContain(closed.item.id);
  });

  it('treats LIKE wildcards in the search as ordinary characters', async () => {
    const res = await anon().get(`/api/v1/public/items?q=${encodeURIComponent('%_[')}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(0);
  });

  it('filters by type, years and scans', async () => {
    const res = await anon().get('/api/v1/public/items?itemType=file&yearFrom=1950&yearTo=1970&hasScans=true');
    expect(res.status).toBe(200);
    expect(res.body.data.every((r) => r.itemType === 'file' && r.scanCount > 0)).toBe(true);
  });

  it('summarises the collection for the home page', async () => {
    const res = await anon().get('/api/v1/public/summary');
    expect(res.status).toBe(200);
    expect(res.body.data.itemCount).toBeGreaterThan(0);
    expect(res.body.data.recent.length).toBeGreaterThan(0);
  });
});
