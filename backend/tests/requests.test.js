/**
 * Integration tests for requests from the public: reading-room visits (booking notice, approval, issue and return),
 * copies (permission to copy, delivery and download) and enquiries (answers and internal notes), plus privacy between
 * members.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { loginAs, publishedItem, catalogueItem, createActiveUser } from './helpers.js';
import { models } from '../src/database/models/index.js';

let archivist;
let head;
let member;
let openItem;
let secondItem;

/**
 * Returns a date some days from today as YYYY-MM-DD.
 *
 * @param {number} days Days ahead.
 * @returns {string}
 */
const daysAhead = (days) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  [archivist, head, member] = await Promise.all([loginAs('archivist'), loginAs('head'), loginAs('searcher')]);
  openItem = await publishedItem(archivist, head, { accessLevel: 'open' });
  secondItem = await publishedItem(archivist, head);
});

/**
 * Makes a visit request for the member.
 *
 * @param {string[]} itemIds Items to see.
 * @returns {Promise<object>} The response.
 */
const requestVisit = (itemIds) =>
  member
    .post('/api/v1/requests')
    .send({ type: 'visit', itemIds, preferredDate: daysAhead(7), purpose: 'Thesis research' });

describe('visits', () => {
  it('books a visit with a reference number and tells the staff', async () => {
    const res = await requestVisit([openItem.id, secondItem.id]);
    expect(res.status).toBe(201);
    expect(res.body.data.referenceNumber).toMatch(/^REQ\/\d{4}\/\d{4}$/);
    expect(res.body.data.requestItems).toHaveLength(2);
    expect(res.body.data.availableActions).toEqual(expect.arrayContaining(['cancel', 'message']));
    expect(
      await models.Notification.count({
        where: { entityId: res.body.data.id, eventType: 'request.submitted', userId: archivist.user.id },
      }),
    ).toBe(1);
  });

  it('refuses a day too soon and items that are not public', async () => {
    const soon = await member
      .post('/api/v1/requests')
      .send({ type: 'visit', itemIds: [openItem.id], preferredDate: daysAhead(0), purpose: 'Research' });
    expect(soon.status).toBe(400);
    const draft = await catalogueItem(archivist);
    const hidden = await requestVisit([draft.id]);
    expect(hidden.status).toBe(400);
  });

  it('approves, issues and takes back items, and completes only when everything is back', async () => {
    const { body } = await requestVisit([openItem.id]);
    const id = body.data.id;
    expect((await archivist.post(`/api/v1/requests/${id}/approve`).send({})).status).toBe(400);
    const when = new Date(Date.now() + 7 * 86400_000).toISOString();
    const approved = await archivist
      .post(`/api/v1/requests/${id}/approve`)
      .send({ scheduledFor: when, response: 'See you then' });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe('approved');
    const issue = await archivist.post(`/api/v1/requests/${id}/items/${openItem.id}/issue`);
    expect(issue.status).toBe(200);
    expect((await archivist.post(`/api/v1/requests/${id}/complete`).send({})).status).toBe(409);
    expect((await member.post(`/api/v1/requests/${id}/cancel`).send({})).status).toBe(409);
    await archivist.post(`/api/v1/requests/${id}/items/${openItem.id}/return`);
    const done = await archivist.post(`/api/v1/requests/${id}/complete`).send({});
    expect(done.body.data.status).toBe('completed');
    expect(await models.Notification.count({ where: { entityId: id, userId: member.user.id } })).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('does not issue an item that is already out to another reader', async () => {
    const when = new Date(Date.now() + 7 * 86400_000).toISOString();
    const a = (await requestVisit([secondItem.id])).body.data.id;
    const b = (await requestVisit([secondItem.id])).body.data.id;
    await archivist.post(`/api/v1/requests/${a}/approve`).send({ scheduledFor: when });
    await archivist.post(`/api/v1/requests/${b}/approve`).send({ scheduledFor: when });
    expect((await archivist.post(`/api/v1/requests/${a}/items/${secondItem.id}/issue`)).status).toBe(200);
    expect((await archivist.post(`/api/v1/requests/${b}/items/${secondItem.id}/issue`)).status).toBe(409);
    await archivist.post(`/api/v1/requests/${a}/items/${secondItem.id}/return`);
  });

  it('lets a member cancel an open request', async () => {
    const { body } = await requestVisit([openItem.id]);
    const res = await member.post(`/api/v1/requests/${body.data.id}/cancel`).send({});
    expect(res.body.data.status).toBe('cancelled');
  });
});

describe('copies', () => {
  it('refuses copies of items that do not allow them', async () => {
    const noCopies = await publishedItem(archivist, head, { copiesAllowed: false });
    const res = await member
      .post('/api/v1/requests')
      .send({ type: 'copy', itemIds: [noCopies.id], copyDetails: 'Pages 1-4', purpose: 'Study' });
    expect(res.status).toBe(400);
  });

  it('delivers a copy as a file that only the member and staff can download', async () => {
    const { body } = await member
      .post('/api/v1/requests')
      .send({ type: 'copy', itemIds: [openItem.id], copyDetails: 'Pages 1-4', purpose: 'Study' });
    const id = body.data.id;
    await head.post(`/api/v1/requests/${id}/approve`).send({});
    const wrong = await head
      .post(`/api/v1/requests/${id}/deliver`)
      .attach('file', Buffer.from('plain text'), 'copy.pdf');
    expect(wrong.status).toBe(400);
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    const delivered = await head
      .post(`/api/v1/requests/${id}/deliver`)
      .field('response', 'Here it is')
      .attach('file', pdf, 'copy.pdf');
    expect(delivered.status).toBe(200);
    expect(delivered.body.data.status).toBe('completed');
    expect(delivered.body.data.deliveredFileKey).toBeUndefined();
    const download = await member.get(`/api/v1/requests/${id}/copy`);
    expect(download.status).toBe(200);
    expect(download.headers['content-disposition']).toMatch(/attachment/);
    const stranger = await loginAs((await createActiveUser('stranger')).email);
    expect((await stranger.get(`/api/v1/requests/${id}/copy`)).status).toBe(404);
    expect((await stranger.get(`/api/v1/requests/${id}`)).status).toBe(404);
  });
});

describe('enquiries', () => {
  it('needs an answer to complete, and keeps internal notes from the member', async () => {
    const { body } = await member
      .post('/api/v1/requests')
      .send({ type: 'enquiry', subject: 'Opening hours', message: 'Are you open on Saturdays?' });
    const id = body.data.id;
    expect(body.data.availableActions).not.toContain('approve');
    await archivist
      .post(`/api/v1/requests/${id}/messages`)
      .send({ body: 'Check with the Senior Archivist', internal: true });
    expect((await member.post(`/api/v1/requests/${id}/messages`).send({ body: 'Hello', internal: true })).status).toBe(
      403,
    );
    expect((await archivist.post(`/api/v1/requests/${id}/complete`).send({})).status).toBe(400);
    const answered = await archivist.post(`/api/v1/requests/${id}/complete`).send({ response: 'No, weekdays only.' });
    expect(answered.body.data.status).toBe('completed');
    const seen = await member.get(`/api/v1/requests/${id}`);
    expect(seen.body.data.staffResponse).toBe('No, weekdays only.');
    expect(seen.body.data.messages.some((m) => m.internal)).toBe(false);
    const staffView = await archivist.get(`/api/v1/requests/${id}`);
    expect(staffView.body.data.messages.some((m) => m.internal)).toBe(true);
  });

  it('lists only the member’s own requests', async () => {
    const other = await loginAs((await createActiveUser('other')).email);
    await other.post('/api/v1/requests').send({ type: 'enquiry', subject: 'Mine only', message: 'A question' });
    const mine = await member.get('/api/v1/requests/mine');
    expect(mine.body.data.every((r) => r.requesterId === member.user.id)).toBe(true);
    expect((await member.get('/api/v1/requests')).status).toBe(403);
  });
});
