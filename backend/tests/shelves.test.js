/**
 * Integration tests for the list of shelves: who may manage it, unique names, retiring and deleting shelves, and
 * choosing an item's shelf from the list.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { loginAs, catalogueItem, anon, rec } from './helpers.js';

let archivist;
let head;
let digitiser;

beforeAll(async () => {
  [archivist, head, digitiser] = await Promise.all([loginAs('archivist'), loginAs('head'), loginAs('digitisation')]);
});

const uniqueName = (label) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Adds a shelf as the Senior Archivist.
 *
 * @param {object} [body] Fields to send.
 * @returns {Promise<object>} The new shelf.
 */
async function addShelf(body = {}) {
  const res = await head.post('/api/v1/shelves').send({ name: uniqueName('Stack Z, shelf'), area: 'Stack Z', ...body });
  expect(res.status).toBe(201);
  return res.body.data;
}

describe('managing shelves', () => {
  it('lets the Senior Archivist add, rename and regroup a shelf, and lists it for every staff member', async () => {
    const shelf = await addShelf({ notes: 'Top shelf, by the window' });
    const renamed = uniqueName('Stack Y, shelf');
    const upd = await head.patch(`/api/v1/shelves/${shelf.id}`).send({ name: renamed, area: 'Stack Y' });
    expect(upd.status).toBe(200);
    expect(upd.body.data).toMatchObject({ name: renamed, area: 'Stack Y', active: true });
    const list = await digitiser.get('/api/v1/shelves');
    expect(list.status).toBe(200);
    expect(list.body.data.find((s) => s.id === shelf.id)).toMatchObject({ name: renamed, itemCount: 0 });
  });

  it('refuses a second shelf with the same name, ignoring capital letters', async () => {
    const shelf = await addShelf();
    const res = await head.post('/api/v1/shelves').send({ name: shelf.name.toUpperCase() });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0]).toMatchObject({ path: 'name' });
  });

  it('does not let the Archivist, the Digitisation Officer or the public change the list', async () => {
    expect((await archivist.post('/api/v1/shelves').send({ name: uniqueName('A') })).status).toBe(403);
    expect((await digitiser.post('/api/v1/shelves').send({ name: uniqueName('D') })).status).toBe(403);
    expect((await anon().get('/api/v1/shelves')).status).toBe(401);
  });

  it('hides retired shelves from the dropdown list but keeps them for the shelves page', async () => {
    const shelf = await addShelf();
    expect((await head.patch(`/api/v1/shelves/${shelf.id}`).send({ active: false })).status).toBe(200);
    const active = await archivist.get('/api/v1/shelves');
    expect(active.body.data.map((s) => s.id)).not.toContain(shelf.id);
    const all = await head.get('/api/v1/shelves?includeRetired=true');
    expect(all.body.data.find((s) => s.id === shelf.id)).toMatchObject({ active: false });
  });

  it('deletes an unused shelf but only retires one that items are on', async () => {
    const unused = await addShelf();
    expect((await head.delete(`/api/v1/shelves/${unused.id}`)).status).toBe(204);
    const used = await addShelf();
    await catalogueItem(archivist, { shelfId: used.id });
    const res = await head.delete(`/api/v1/shelves/${used.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Retire it instead/);
  });
});

describe("an item's shelf", () => {
  it('is chosen from the list, shown with the item and used to filter and search the items list', async () => {
    const shelf = await addShelf();
    const item = await catalogueItem(archivist, { shelfId: shelf.id });
    const detail = await archivist.get(`/api/v1/items/${item.id}`);
    expect(detail.body.data.shelf).toMatchObject({ id: shelf.id, name: shelf.name });
    expect(detail.body.data.missing.map((m) => m.field)).not.toContain('shelfId');
    const filtered = await archivist.get(`/api/v1/items?shelfId=${shelf.id}`);
    expect(filtered.body.data.map((i) => i.id)).toEqual([item.id]);
    expect(filtered.body.data[0].shelf.name).toBe(shelf.name);
    const searched = await archivist.get(`/api/v1/items?q=${encodeURIComponent(shelf.name)}`);
    expect(searched.body.data.map((i) => i.id)).toContain(item.id);
  });

  it('cannot be a shelf that does not exist or has been retired, but an item may stay on a retired shelf', async () => {
    const shelf = await addShelf();
    const item = await catalogueItem(archivist, { shelfId: shelf.id });
    await head.patch(`/api/v1/shelves/${shelf.id}`).send({ active: false });

    // The item keeps its shelf when other fields are saved.
    const kept = await archivist
      .patch(`/api/v1/items/${item.id}`)
      .send({ version: item.version, shelfId: shelf.id, extent: '2 volumes' });
    expect(kept.status).toBe(200);

    // A different item cannot be put on the retired shelf.
    const other = await catalogueItem(archivist);
    const refused = await archivist
      .patch(`/api/v1/items/${other.id}`)
      .send({ version: other.version, shelfId: shelf.id });
    expect(refused.status).toBe(422);
    expect(refused.body.error.details[0]).toMatchObject({ path: 'shelfId' });
    expect(refused.body.error.details[0].message).toMatch(/retired/);

    const unknown = await archivist
      .post('/api/v1/items')
      .send(await rec({ title: 'Nowhere', shelfId: '00000000-0000-4000-8000-000000000000' }));
    expect(unknown.status).toBe(422);
  });
});
