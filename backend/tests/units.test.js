/**
 * Integration tests for library units: who may set them up, unique names and codes, retiring and deleting units,
 * and the unit of items and digitisation projects. Once a unit is in use, new items and projects must name theirs.
 *
 * The units made here are removed afterwards, so the other test files keep running with no unit in use.
 *
 * @author Kwasi Adabo Boakye
 */

import { inflateRawSync } from 'node:zlib';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { models } from '../src/database/models/index.js';
import { loginAs, uniq, testShelfId } from './helpers.js';

let admin;
let head;
let archivist;
let digitiser;
const made = [];

beforeAll(async () => {
  [admin, head, archivist, digitiser] = await Promise.all([
    loginAs('admin'),
    loginAs('head'),
    loginAs('archivist'),
    loginAs('digitisation'),
  ]);
});

afterAll(async () => {
  if (!made.length) return;
  await models.Item.update({ unitId: null }, { where: { unitId: made } });
  await models.DigitisationProject.update({ unitId: null }, { where: { unitId: made } });
  await models.Unit.destroy({ where: { id: made } });
});

/**
 * Adds a unit.
 *
 * @param {object} client Logged-in client allowed to manage units.
 * @param {object} [body] Fields to send.
 * @returns {Promise<object>} The new unit.
 */
async function addUnit(client = head, body = {}) {
  const code = uniq('u').slice(-12);
  const res = await client.post('/api/v1/units').send({ code, name: `Unit ${code}`, ...body });
  expect(res.status).toBe(201);
  made.push(res.body.data.id);
  return res.body.data;
}

describe('setting up units', () => {
  it('lets the Administrator and the Head Librarian add units, and lists them for staff', async () => {
    const a = await addUnit(admin, { description: 'Rare books and manuscripts' });
    const h = await addUnit(head);
    expect(a.code).toBe(a.code.toUpperCase());
    const list = await digitiser.get('/api/v1/units');
    expect(list.status).toBe(200);
    expect(list.body.data.map((u) => u.id)).toEqual(expect.arrayContaining([a.id, h.id]));
    expect(list.body.data.find((u) => u.id === a.id)).toMatchObject({ itemCount: 0, projectCount: 0 });
  });

  it('refuses other staff', async () => {
    expect((await archivist.post('/api/v1/units').send({ code: 'NOPE', name: 'Not allowed' })).status).toBe(403);
    expect((await digitiser.post('/api/v1/units').send({ code: 'NOPE', name: 'Not allowed' })).status).toBe(403);
  });

  it('refuses a duplicate name or code, and a code with spaces', async () => {
    const u = await addUnit();
    const byName = await head.post('/api/v1/units').send({ code: uniq('x').slice(-10), name: u.name.toUpperCase() });
    expect(byName.status).toBe(422);
    expect(byName.body.error.details[0]).toMatchObject({ path: 'name' });
    const byCode = await head.post('/api/v1/units').send({ code: u.code.toLowerCase(), name: uniq('Other') });
    expect(byCode.status).toBe(422);
    expect(byCode.body.error.details[0]).toMatchObject({ path: 'code' });
    expect((await head.post('/api/v1/units').send({ code: 'A B', name: uniq('Spaced') })).status).toBe(422);
  });
});

describe('the unit of an item', () => {
  it('requires a unit for a new item once units exist, and filters items by unit', async () => {
    const u = await addUnit();
    const without = await archivist.post('/api/v1/items').send({ itemType: 'book', title: 'No unit' });
    expect(without.status).toBe(422);
    expect(without.body.error.details[0]).toMatchObject({ path: 'unitId' });
    const reg = await archivist.post('/api/v1/items').send({ itemType: 'book', title: 'In a unit', unitId: u.id });
    expect(reg.status).toBe(201);
    const detail = await archivist.get(`/api/v1/items/${reg.body.data.id}`);
    expect(detail.body.data.unit).toMatchObject({ id: u.id, name: u.name });
    const list = await archivist.get('/api/v1/items').query({ unitId: u.id });
    expect(list.body.data.map((i) => i.id)).toEqual([reg.body.data.id]);
    expect(list.body.data[0].unit).toMatchObject({ id: u.id });
  });

  it('keeps a retired unit on its items but offers it no longer, and will not delete a unit in use', async () => {
    const u = await addUnit();
    const other = await addUnit();
    const reg = await archivist.post('/api/v1/items').send({ itemType: 'book', title: 'Retired unit', unitId: u.id });
    expect((await head.delete(`/api/v1/units/${u.id}`)).status).toBe(409);
    expect((await head.patch(`/api/v1/units/${u.id}`).send({ active: false })).status).toBe(200);
    expect((await archivist.get('/api/v1/units')).body.data.some((x) => x.id === u.id)).toBe(false);
    const item = (await archivist.get(`/api/v1/items/${reg.body.data.id}`)).body.data;
    expect(item.unit).toMatchObject({ id: u.id, active: false });
    // Saving other changes keeps the retired unit; choosing it again is refused.
    const keep = await archivist.patch(`/api/v1/items/${item.id}`).send({ version: item.version, extent: '2 vols' });
    expect(keep.status).toBe(200);
    const again = await archivist
      .post('/api/v1/items')
      .send({ itemType: 'book', title: 'Retired again', unitId: u.id });
    expect(again.status).toBe(422);
    const moved = await archivist
      .patch(`/api/v1/items/${item.id}`)
      .send({ version: keep.body.data.version, unitId: other.id });
    expect(moved.status).toBe(200);
    expect(moved.body.data.unitId).toBe(other.id);
    expect((await head.delete(`/api/v1/units/${u.id}`)).status).toBe(204);
  });
});

describe('the unit of a digitisation project', () => {
  it('requires a unit for a new project, and lets a manager move it to another unit', async () => {
    const u = await addUnit();
    const other = await addUnit();
    expect((await head.post('/api/v1/digitisation/projects').send({ title: 'No unit project' })).status).toBe(422);
    const p = await head.post('/api/v1/digitisation/projects').send({ title: 'Unit project', unitId: u.id });
    expect(p.status).toBe(201);
    const list = await digitiser.get('/api/v1/digitisation/projects').query({ unitId: u.id });
    expect(list.body.data.map((x) => x.id)).toEqual([p.body.data.id]);
    expect(list.body.data[0].unit).toMatchObject({ id: u.id });
    expect(
      (await digitiser.patch(`/api/v1/digitisation/projects/${p.body.data.id}`).send({ unitId: other.id })).status,
    ).toBe(403);
    const moved = await head.patch(`/api/v1/digitisation/projects/${p.body.data.id}`).send({ unitId: other.id });
    expect(moved.status).toBe(200);
    const shown = await head.get(`/api/v1/digitisation/projects/${p.body.data.id}`);
    expect(shown.body.data.unit).toMatchObject({ id: other.id, name: other.name });
    expect((await head.get('/api/v1/units')).body.data.find((x) => x.id === other.id).projectCount).toBe(1);
  });
});

/**
 * Reads one file out of a ZIP archive written by the app (sizes are in the local headers).
 *
 * @param {Buffer} buf The archive.
 * @param {string} wanted Name of the entry.
 * @returns {string|null} Its text.
 */
function unzipEntry(buf, wanted) {
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extra = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen);
    const start = at + 30 + nameLen + extra;
    if (name === wanted) return inflateRawSync(buf.subarray(start, start + size)).toString('utf8');
    at = start + size;
  }
  return null;
}

/**
 * Downloads the archives index and returns the text of its body, paragraph by paragraph.
 *
 * @param {object} client Logged-in client.
 * @param {object} [query] Query string.
 * @returns {Promise<{ res: object, text: string }>}
 */
async function downloadIndex(client, query = {}) {
  const res = await client
    .get('/api/v1/units/archives-index')
    .query(query)
    .buffer(true)
    .parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  if (res.status !== 200) return { res, text: '' };
  const xml = unzipEntry(res.body, 'word/document.xml');
  const text = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&');
  return { res, text };
}

describe('the archives index', () => {
  it('lists the items of each unit shelf by shelf, numbered within the unit, as a Word document', async () => {
    const a = await addUnit(head, { name: `Aardvark Papers ${uniq('n')}` });
    const b = await addUnit(head);
    const shelfId = await testShelfId();
    const add = (unitId, title, identifier, extra = {}) =>
      archivist.post('/api/v1/items').send({ itemType: 'letter', title, identifier, unitId, shelfId, ...extra });
    await add(a.id, 'First letter', 'AP/1', { yearStart: 1958, yearEnd: 1960, condition: 'fragile' });
    await add(a.id, 'Second letter', 'AP/2', { dateExpression: '1961' });
    await add(b.id, 'Other unit item', 'OU/1');

    const { res, text } = await downloadIndex(digitiser);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('wordprocessingml');
    expect(res.headers['content-disposition']).toMatch(/archives-index-\d{4}\.docx/);
    expect(text).toContain('ARCHIVES INDEX');
    expect(text).toContain(a.name.toUpperCase());
    expect(text).toContain(b.name.toUpperCase());
    // Former reference numbers in order, the shelf and the unit's range on the first row only.
    const section = text.slice(text.indexOf(a.name.toUpperCase()));
    expect(section.indexOf('AP/1')).toBeLessThan(section.indexOf('AP/2'));
    expect(section).toContain(`${a.code}  1 - 2`);
    expect(section).toContain('1958-1960');
    expect(section).toContain('Fragile');
    expect(section).toContain('Test shelf');

    const one = await downloadIndex(digitiser, { unitId: b.id });
    expect(one.res.headers['content-disposition']).toContain(`archives-index-${b.code}-`);
    expect(one.text).toContain('Other unit item');
    expect(one.text).not.toContain('First letter');
  });

  it('is refused to members of the public', async () => {
    const member = await loginAs('member');
    expect((await member.get('/api/v1/units/archives-index')).status).toBe(403);
  });
});
