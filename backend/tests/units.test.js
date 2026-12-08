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
import { loginAs, uniq, rec } from './helpers.js';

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
  await models.Item.update({ unitId: null, classId: null }, { where: { unitId: made } });
  await models.RecordClass.destroy({ where: { unitId: made } });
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
  it('lets the Administrator and the Senior Archivist add units, and lists them for staff', async () => {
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

  it('refuses a duplicate name or code, and a code with other characters', async () => {
    const u = await addUnit();
    const byName = await head.post('/api/v1/units').send({ code: uniq('x').slice(-10), name: u.name.toUpperCase() });
    expect(byName.status).toBe(422);
    expect(byName.body.error.details[0]).toMatchObject({ path: 'name' });
    const byCode = await head.post('/api/v1/units').send({ code: u.code.toLowerCase(), name: uniq('Other') });
    expect(byCode.status).toBe(422);
    expect(byCode.body.error.details[0]).toMatchObject({ path: 'code' });
    expect((await head.post('/api/v1/units').send({ code: 'A!B', name: uniq('Odd') })).status).toBe(422);
  });
});

describe('the unit of an item', () => {
  it('requires a unit for a new item once units exist, and filters items by unit', async () => {
    const u = await addUnit();
    const without = await archivist.post('/api/v1/items').send(await rec({ title: 'No unit', unitId: null }));
    expect(without.status).toBe(422);
    expect(without.body.error.details[0]).toMatchObject({ path: 'unitId' });
    const reg = await archivist.post('/api/v1/items').send(await rec({ title: 'In a unit', unitId: u.id }));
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
    const reg = await archivist.post('/api/v1/items').send(await rec({ title: 'Retired unit', unitId: u.id }));
    expect((await head.delete(`/api/v1/units/${u.id}`)).status).toBe(409);
    expect((await head.patch(`/api/v1/units/${u.id}`).send({ active: false })).status).toBe(200);
    expect((await archivist.get('/api/v1/units')).body.data.some((x) => x.id === u.id)).toBe(false);
    const item = (await archivist.get(`/api/v1/items/${reg.body.data.id}`)).body.data;
    expect(item.unit).toMatchObject({ id: u.id, active: false });
    // Saving other changes keeps the retired unit; choosing it again is refused.
    const keep = await archivist.patch(`/api/v1/items/${item.id}`).send({ version: item.version, extent: '2 vols' });
    expect(keep.status).toBe(200);
    const again = await archivist.post('/api/v1/items').send(await rec({ title: 'Retired again', unitId: u.id }));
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
 * Downloads the class list and returns the text of its body, paragraph by paragraph.
 *
 * @param {object} client Logged-in client.
 * @param {object} [query] Query string.
 * @returns {Promise<{ res: object, text: string }>}
 */
async function downloadIndex(client, query = {}) {
  const res = await client
    .get('/api/v1/units/class-list')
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

describe('record groups and classes', () => {
  it('shows a record group with its classes in reference order, as set up from the published lists', async () => {
    const mag2 = await models.Unit.findOne({ where: { code: 'MAG 2' } });
    const res = await archivist.get(`/api/v1/units/${mag2.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.classes.map((c) => c.reference)).toEqual([
      'MAG 2/1',
      'MAG 2/2',
      'MAG 2/2/1',
      'MAG 2/2/2',
      'MAG 2/2/3',
      'MAG 2/3',
      'MAG 2/4',
      'MAG 2/5',
    ]);
  });

  it('adds classes, refuses a duplicate code, and suggests the next reference in a class', async () => {
    const u = await addUnit(head, { code: `MAG T${uniq('').slice(-4)}`.toUpperCase() });
    const cls = await head
      .post(`/api/v1/units/${u.id}/classes`)
      .send({ code: '6', title: 'Land and Boundary Disputes' });
    expect(cls.status).toBe(201);
    expect(cls.body.data.reference).toBe(`${u.code}/6`);
    expect((await head.post(`/api/v1/units/${u.id}/classes`).send({ code: '6', title: 'Again' })).status).toBe(422);
    expect((await archivist.post(`/api/v1/units/${u.id}/classes`).send({ code: '7', title: 'No' })).status).toBe(403);

    let next = await archivist.get(`/api/v1/units/classes/${cls.body.data.id}/next-reference`);
    expect(next.body.data.reference).toBe(`${u.code}/6/1`);
    const reg = await archivist.post('/api/v1/items').send({
      itemType: 'file',
      title: 'Boundary papers',
      unitId: u.id,
      classId: cls.body.data.id,
      archivalReference: `${u.code.toLowerCase()} / 6 / 4`,
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.archivalReference).toBe(`${u.code}/6/4`);
    next = await archivist.get(`/api/v1/units/classes/${cls.body.data.id}/next-reference`);
    expect(next.body.data.reference).toBe(`${u.code}/6/5`);

    // The same reference twice, or a class from another group, is refused.
    const dup = await archivist
      .post('/api/v1/items')
      .send({ itemType: 'file', title: 'Copy', unitId: u.id, archivalReference: `${u.code}/6/4` });
    expect(dup.status).toBe(422);
    expect(dup.body.error.details[0]).toMatchObject({ path: 'archivalReference' });
    const mag2 = await models.Unit.findOne({ where: { code: 'MAG 2' } });
    const wrong = await archivist
      .post('/api/v1/items')
      .send({ itemType: 'file', title: 'Wrong', unitId: mag2.id, classId: cls.body.data.id });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.details[0]).toMatchObject({ path: 'classId' });
    expect((await head.delete(`/api/v1/units/classes/${cls.body.data.id}`)).status).toBe(409);
  });
});

describe('the thirty-year rule', () => {
  it('closes a record under thirty years old until thirty years after its last date, and opens older ones', async () => {
    const u = await addUnit();
    const recent = await archivist
      .post('/api/v1/items')
      .send({ itemType: 'minute_book', title: 'Recent minutes', unitId: u.id, yearStart: 2001, yearEnd: 2003 });
    expect(recent.body.data).toMatchObject({ accessLevel: 'closed', closedUntil: '2034-01-01' });
    const old = await archivist
      .post('/api/v1/items')
      .send({ itemType: 'file', title: 'Old file', unitId: u.id, yearStart: 1946 });
    expect(old.body.data).toMatchObject({ accessLevel: 'open', closedUntil: null });
    const chosen = await archivist
      .post('/api/v1/items')
      .send({ itemType: 'file', title: 'Restricted file', unitId: u.id, yearStart: 1950, accessLevel: 'restricted' });
    expect(chosen.body.data.accessLevel).toBe('restricted');
  });
});

describe('the class list', () => {
  it('lists each record group class by class, in reference order, with access, as a Word document', async () => {
    const u = await addUnit(head, { name: `Aardvark Council ${uniq('n')}` });
    const c1 = (
      await head
        .post(`/api/v1/units/${u.id}/classes`)
        .send({ code: '2', title: 'Native Affairs', dateRange: '1935-59' })
    ).body.data;
    const c2 = (await head.post(`/api/v1/units/${u.id}/classes`).send({ code: '10', title: 'Reports' })).body.data;
    const add = (fields) => archivist.post('/api/v1/items').send({ itemType: 'file', unitId: u.id, ...fields });
    await add({ title: 'Tenth report', classId: c2.id, archivalReference: `${u.code}/10/1`, yearStart: 1950 });
    await add({
      title: 'Second native affairs file',
      classId: c1.id,
      archivalReference: `${u.code}/2/10`,
      yearStart: 1946,
      volumes: 3,
      identifier: '0079',
    });
    await add({
      title: 'First native affairs file',
      classId: c1.id,
      archivalReference: `${u.code}/2/2`,
      yearStart: 1945,
      accessLevel: 'restricted',
    });

    const { res, text } = await downloadIndex(digitiser, { unitId: u.id });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('wordprocessingml');
    expect(text).toContain('CLASS LIST');
    expect(text).toContain(`RECORD GROUP ${u.code}`);
    expect(text).toContain(`${u.code}/2  Native Affairs, 1935-59`);
    // Classes and records in reference order: 2 before 10, 2/2 before 2/10.
    expect(text.indexOf(`${u.code}/2  Native`)).toBeLessThan(text.indexOf(`${u.code}/10  Reports`));
    expect(text.indexOf(`${u.code}/2/2\n`)).toBeLessThan(text.indexOf(`${u.code}/2/10\n`));
    expect(text).toContain('Former ref. 0079');
    expect(text).toContain('Restricted');
    expect(text).toContain('Not yet released');
  });

  it('is refused to searchers', async () => {
    const searcher = await loginAs('searcher');
    expect((await searcher.get('/api/v1/units/class-list')).status).toBe(403);
  });
});
