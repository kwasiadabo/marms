/**
 * Shared helpers for the backend integration tests: an in-memory application instance, the seeded demonstration
 * accounts, logged-in test clients and fixtures for items in each stage of the workflow.
 *
 * @author Kwasi Adabo Boakye
 */

import request from 'supertest';
import { createApp } from '../src/app.js';
import { models } from '../src/database/models/index.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';

export const app = createApp();
export const PASSWORD = 'ChangeMe!2026';

export const USERS = {
  admin: 'admin@marms.local',
  head: 'senior.archivist@marms.local',
  archivist: 'archivist@marms.local',
  digitisation: 'digitisation@marms.local',
  attendant: 'attendant@marms.local',
  cashier: 'cashier@marms.local',
  transcriber: 'transcriber@marms.local',
  translator: 'translator@marms.local',
  management: 'management@marms.local',
  searcher: 'searcher@marms.local',
};

/**
 * Signs in as a seeded account and returns a test client whose write requests send the CSRF header automatically,
 * as the real frontend does.
 *
 * @param {string} who Key of `USERS` (for example "chief") or an email address.
 * @param {string} [password=PASSWORD] The password to sign in with (the seeded accounts share one).
 * @returns {Promise<{ agent: object, user: object, csrf: string, get: Function, post: Function, patch: Function,
 *   put: Function, delete: Function }>}
 * @throws {Error} When sign-in fails.
 */
export async function loginAs(who, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email: USERS[who] || who, password });
  if (res.status !== 200) throw new Error(`Login failed for ${who}: ${res.status} ${JSON.stringify(res.body)}`);
  const csrf = res.headers['set-cookie']
    .find((c) => c.startsWith('marms_csrf='))
    .split(';')[0]
    .split('=')[1];

  /**
   * Creates a request function for an HTTP method that adds the CSRF header.
   *
   * @param {string} method Supertest method name, for example "post".
   * @returns {(url: string) => object}
   */
  const wrap = (method) => (url) => agent[method](url).set('X-CSRF-Token', csrf);
  return {
    agent,
    user: res.body.data.user,
    csrf,
    get: (url) => agent.get(url),
    post: wrap('post'),
    patch: wrap('patch'),
    put: wrap('put'),
    delete: wrap('delete'),
  };
}

/**
 * Returns a test client with no session, for testing public and anonymous access.
 *
 * @returns {object}
 */
export const anon = () => request(app);

let counter = 0;

/**
 * Generates a unique value for codes and identifiers, so tests do not collide with each other or with earlier runs.
 *
 * @param {string} [p='T'] Prefix.
 * @returns {string}
 */
export const uniq = (p = 'T') => `${p}${Date.now().toString(36)}${(counter += 1)}`;

/**
 * Creates an active account with the demonstration password, for tests that lock, time out or otherwise spoil an
 * account so they cannot disturb the seeded accounts other tests use.
 *
 * @param {string} label Part of the email address, for readability.
 * @param {string} [roleCode] Role to give the account.
 * @returns {Promise<{ id: string, email: string }>}
 */
export async function createActiveUser(label, roleCode = 'searcher') {
  const email = `${uniq(label)}@marms.local`.toLowerCase();
  const user = await models.User.create({
    email,
    fullName: `Test ${label}`,
    passwordHash: await hashPassword(PASSWORD),
    status: 'active',
    emailVerifiedAt: new Date(),
    userType: roleCode === 'searcher' ? 'member' : 'staff',
  });
  const role = await models.Role.findOne({ where: { code: roleCode } });
  await models.UserRole.create({ userId: user.id, roleId: role.id });
  return { id: user.id, email };
}

// Catalogue fields that make an item complete enough to be approved.
export const COMPLETE = {
  description: 'A test item.',
  extent: '1 volume',
  language: 'English',
  dateExpression: '1960',
  yearStart: 1960,
};

let unitId;

/**
 * Returns the record group test records are placed in (MAG 1, set up by the record-groups seeder).
 *
 * @returns {Promise<string>} Identifier of the record group.
 */
export async function testUnitId() {
  if (!unitId) unitId = (await models.Unit.findOne({ where: { code: 'MAG 1' } })).id;
  return unitId;
}

/**
 * Builds the body for registering a record: a file in the test record group, with the given fields.
 *
 * @param {object} [fields={}] Fields to set or override, such as title.
 * @returns {Promise<object>}
 */
export async function rec(fields = {}) {
  return { itemType: 'file', title: `Test record ${uniq('R')}`, unitId: await testUnitId(), ...fields };
}

/**
 * A unique archival reference in the test record group, such as "MAG 1/1/T1abc".
 *
 * @returns {string}
 */
export const uniqRef = () => `MAG 1/1/${uniq('T')}`;

let shelfId;

/**
 * Returns the shelf the test items are placed on, creating it the first time.
 *
 * @returns {Promise<string>} Identifier of the shelf.
 */
export async function testShelfId() {
  if (!shelfId) {
    const [shelf] = await models.Shelf.findOrCreate({ where: { name: 'Test shelf' }, defaults: { area: 'Tests' } });
    shelfId = shelf.id;
  }
  return shelfId;
}

/**
 * Registers an item and fills in the catalogue (on the test shelf) so it can go for approval.
 *
 * @param {object} client Logged-in client allowed to register and catalogue (the archivist).
 * @param {object} [overrides={}] Field values to change, such as accessLevel.
 * @returns {Promise<object>} The item, in cataloguing.
 * @throws {Error} When a step fails.
 */
export async function catalogueItem(client, overrides = {}) {
  const reg = await client.post('/api/v1/items').send(await rec());
  if (reg.status !== 201) throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.body)}`);
  const upd = await client.patch(`/api/v1/items/${reg.body.data.id}`).send({
    version: reg.body.data.version,
    ...COMPLETE,
    shelfId: await testShelfId(),
    archivalReference: uniqRef(),
    ...overrides,
  });
  if (upd.status !== 200) throw new Error(`catalogue failed: ${upd.status} ${JSON.stringify(upd.body)}`);
  return upd.body.data;
}

/**
 * Takes a workflow action on an item and fails the test helper loudly if it is refused.
 *
 * @param {object} client Logged-in client.
 * @param {string} id Identifier of the item.
 * @param {string} action Workflow action.
 * @param {string} [note] Note for the action.
 * @returns {Promise<object>} The item after the action.
 */
export async function act(client, id, action, note) {
  const res = await client.post(`/api/v1/items/${id}/transition`).send({ action, note });
  if (res.status !== 200) throw new Error(`${action} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

/**
 * Creates an item that is published on the portal: catalogued by the archivist and approved by the senior archivist.
 *
 * @param {object} archivist Logged-in archivist client.
 * @param {object} head Logged-in senior archivist client.
 * @param {object} [overrides={}] Field values to change.
 * @returns {Promise<object>} The published item.
 */
export async function publishedItem(archivist, head, overrides = {}) {
  const item = await catalogueItem(archivist, overrides);
  await act(archivist, item.id, 'submit_for_approval');
  return act(head, item.id, 'approve');
}

/**
 * Makes a small PNG image to upload as a scan.
 *
 * @returns {Promise<Buffer>}
 */
export async function pngPage() {
  const sharp = (await import('sharp')).default;
  return sharp({ create: { width: 200, height: 260, channels: 3, background: '#efe9da' } })
    .png()
    .toBuffer();
}

const PROFILE = {
  category: 'ghanaian',
  nationality: 'Ghanaian',
  idType: 'ghana_card',
  idNumber: 'GHA-000000000-0',
  phone: '0240000000',
  purpose: 'Research on the history of the Asante kingdom',
};

/**
 * Makes an approved searcher holding a paid Temporary Visitor's Pass valid today, through the same steps as the desk
 * (apply, approve, issue the pass, pay at the Cashier), and returns them signed in to the API.
 *
 * @param {string} [label='Searcher'] Part of the account's email address.
 * @returns {Promise<object>} The logged-in client of the searcher.
 */
export async function searcherWithPass(label = 'Searcher') {
  const { email } = await createActiveUser(label, 'searcher');
  const searcher = await loginAs(email);
  const [archivist, cashier] = await Promise.all([loginAs('archivist'), loginAs('cashier')]);
  const applied = await searcher.put('/api/v1/searchroom/me/profile').send(PROFILE);
  if (applied.status !== 200) throw new Error(`apply failed: ${applied.status} ${JSON.stringify(applied.body)}`);
  await archivist.post(`/api/v1/searchroom/searchers/${searcher.user.id}/decision`).send({ action: 'approve' });
  const pass = await archivist.post(`/api/v1/searchroom/searchers/${searcher.user.id}/tickets`).send({ kind: 'pass' });
  if (pass.status !== 201) throw new Error(`pass failed: ${pass.status} ${JSON.stringify(pass.body)}`);
  const paid = await cashier
    .post('/api/v1/payments')
    .send({ refType: 'ticket', refId: pass.body.data.id, amount: Number(pass.body.data.fee), method: 'cash' });
  if (paid.status !== 201) throw new Error(`payment failed: ${paid.status} ${JSON.stringify(paid.body)}`);
  return searcher;
}
