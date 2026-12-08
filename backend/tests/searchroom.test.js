/**
 * Integration tests for the search room and payments: searcher applications and approval, tickets and passes paid
 * at the Cashier (cash and MoMo), the visitors' book, productions of open, restricted and closed records with the
 * three-at-a-time limit, priced copy requests that must be paid before delivery, and voiding a payment.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { models } from '../src/database/models/index.js';
import { clearSettingsCache } from '../src/services/settings.service.js';
import { loginAs, publishedItem, createActiveUser, searcherWithPass, uniq } from './helpers.js';

let archivist;
let head;
let attendant;
let cashier;

beforeAll(async () => {
  [archivist, head, attendant, cashier] = await Promise.all([
    loginAs('archivist'),
    loginAs('head'),
    loginAs('attendant'),
    loginAs('cashier'),
  ]);
});

const PROFILE = {
  category: 'non_ghanaian_student',
  nationality: 'Nigerian',
  idType: 'passport',
  idNumber: 'A00000000',
  phone: '0550000000',
  purpose: 'Doctoral research on Asante court records',
};

describe('searchers and tickets', () => {
  it('takes an application, needs the Archivist to approve it, and prices the pass by category', async () => {
    const { email } = await createActiveUser('Applicant', 'searcher');
    const s = await loginAs(email);
    const applied = await s.put('/api/v1/searchroom/me/profile').send(PROFILE);
    expect(applied.status).toBe(200);
    expect(applied.body.data.searcherProfile.status).toBe('pending');

    // A pass cannot be issued before approval, and the attendant cannot approve.
    expect(
      (await attendant.post(`/api/v1/searchroom/searchers/${s.user.id}/tickets`).send({ kind: 'pass' })).status,
    ).toBe(409);
    expect(
      (await attendant.post(`/api/v1/searchroom/searchers/${s.user.id}/decision`).send({ action: 'approve' })).status,
    ).toBe(403);
    const reject = await archivist
      .post(`/api/v1/searchroom/searchers/${s.user.id}/decision`)
      .send({ action: 'reject' });
    expect(reject.status).toBe(400);
    expect(
      (await archivist.post(`/api/v1/searchroom/searchers/${s.user.id}/decision`).send({ action: 'approve' })).status,
    ).toBe(200);

    const ticket = await attendant.post(`/api/v1/searchroom/searchers/${s.user.id}/tickets`).send({ kind: 'ticket' });
    expect(ticket.status).toBe(201);
    expect(ticket.body.data).toMatchObject({ kind: 'ticket', status: 'awaiting_payment' });
    expect(Number(ticket.body.data.fee)).toBe(100); // non-Ghanaian student, yearly ticket
    const pass = await attendant.post(`/api/v1/searchroom/searchers/${s.user.id}/tickets`).send({ kind: 'pass' });
    expect(Number(pass.body.data.fee)).toBe(10);
  });

  it('registers a walk-in at the desk, approving at once when the desk may approve', async () => {
    const res = await archivist
      .post('/api/v1/searchroom/searchers')
      .send({ ...PROFILE, fullName: `Walk In ${uniq('w')}`, category: 'ghanaian', nationality: 'Ghanaian' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ hasEmail: false, searcherProfile: { status: 'approved' } });
    const byAttendant = await attendant
      .post('/api/v1/searchroom/searchers')
      .send({ ...PROFILE, fullName: `Walk In ${uniq('w')}` });
    expect(byAttendant.body.data.searcherProfile.status).toBe('pending');
  });
});

describe('payments', () => {
  it('activates a pass when paid by MoMo, refuses a wrong amount or a reused MoMo transaction, and voids', async () => {
    const res = await archivist
      .post('/api/v1/searchroom/searchers')
      .send({ ...PROFILE, fullName: `Payer ${uniq('p')}`, category: 'ghanaian', nationality: 'Ghanaian' });
    const userId = res.body.data.id;
    const pass = (await attendant.post(`/api/v1/searchroom/searchers/${userId}/tickets`).send({ kind: 'pass' })).body
      .data;
    expect(Number(pass.fee)).toBe(10);

    const base = { refType: 'ticket', refId: pass.id, method: 'momo', momoNetwork: 'mtn', momoNumber: '0240000000' };
    expect((await cashier.post('/api/v1/payments').send({ ...base, amount: 10 })).status).toBe(422); // no MoMo ID
    expect((await cashier.post('/api/v1/payments').send({ ...base, amount: 20, momoReference: 'X1' })).status).toBe(
      422,
    );
    expect((await attendant.post('/api/v1/payments').send({ ...base, amount: 10, momoReference: 'X1' })).status).toBe(
      403,
    );
    const ref = uniq('MOMO');
    const paid = await cashier.post('/api/v1/payments').send({ ...base, amount: 10, momoReference: ref });
    expect(paid.status).toBe(201);
    expect(paid.body.data.receiptNumber).toMatch(/^RCT\/\d{4}\/\d{4}$/);
    expect((await models.SearcherTicket.findByPk(pass.id)).status).toBe('active');

    // The same MoMo transaction cannot pay twice.
    const other = (await attendant.post(`/api/v1/searchroom/searchers/${userId}/tickets`).send({ kind: 'pass' })).body
      .data;
    const again = await cashier
      .post('/api/v1/payments')
      .send({ ...base, refId: other.id, amount: 10, momoReference: ref });
    expect(again.status).toBe(409);

    const takings = await cashier.get('/api/v1/payments/takings');
    expect(takings.body.data.payments.some((p) => p.id === paid.body.data.id)).toBe(true);
    expect(takings.body.data.byMethod.momo).toBeGreaterThanOrEqual(10);

    // Voiding needs a reason and the right permission, and puts the pass back to unpaid.
    expect(
      (await cashier.post(`/api/v1/payments/${paid.body.data.id}/void`).send({ reason: 'Wrong person' })).status,
    ).toBe(403);
    const voided = await head
      .post(`/api/v1/payments/${paid.body.data.id}/void`)
      .send({ reason: 'Recorded against the wrong pass' });
    expect(voided.status).toBe(200);
    expect((await models.SearcherTicket.findByPk(pass.id)).status).toBe('awaiting_payment');
  });
});

/**
 * Sets the last time of day records are fetched, so the tests do not depend on when they run.
 *
 * @param {string|null} value "HH:MM", or null for the default.
 */
async function setLastRequestTime(value) {
  if (value === null) await models.SystemSetting.destroy({ where: { key: 'searchRoom.lastRequestTime' } });
  else {
    const row = await models.SystemSetting.findOne({ where: { key: 'searchRoom.lastRequestTime' } });
    if (row) await row.update({ value });
    else await models.SystemSetting.create({ key: 'searchRoom.lastRequestTime', value, category: 'searchRoom' });
  }
  clearSettingsCache();
}

describe('the search room', () => {
  beforeAll(() => setLastRequestTime('23:59'));
  afterAll(() => setLastRequestTime(null));

  it('produces open records to a signed-in searcher, three at a time, and keeps them until returned', async () => {
    const searcher = await searcherWithPass('Desk');
    const items = [];
    for (let i = 0; i < 4; i += 1) items.push(await publishedItem(archivist, head));

    // Asked for before signing in: issuing waits for the visitors' book.
    const prods = [];
    for (const it of items) {
      const p = await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: it.id });
      expect(p.status).toBe(201);
      expect(p.body.data.status).toBe('approved');
      prods.push(p.body.data);
    }
    expect((await attendant.post(`/api/v1/searchroom/productions/${prods[0].id}/issue`).send({})).status).toBe(409);
    const visit = await attendant.post(`/api/v1/searchroom/searchers/${searcher.user.id}/sign-in`).send({ seat: 'A3' });
    expect(visit.status).toBe(201);
    expect((await attendant.post(`/api/v1/searchroom/searchers/${searcher.user.id}/sign-in`).send({})).status).toBe(
      409,
    );

    for (const p of prods.slice(0, 3))
      expect(
        (await attendant.post(`/api/v1/searchroom/productions/${p.id}/issue`).send({ condition: 'good' })).status,
      ).toBe(200);
    const fourth = await attendant.post(`/api/v1/searchroom/productions/${prods[3].id}/issue`).send({});
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.message).toMatch(/no more than 3/);

    const desk = await attendant.get('/api/v1/searchroom/desk');
    expect(desk.body.data.out.filter((p) => p.userId === searcher.user.id)).toHaveLength(3);

    // Cannot sign out holding records; returns, then signs out.
    expect((await attendant.post(`/api/v1/searchroom/visits/${visit.body.data.id}/sign-out`)).status).toBe(409);
    for (const p of prods.slice(0, 3))
      expect(
        (await attendant.post(`/api/v1/searchroom/productions/${p.id}/return`).send({ condition: 'good' })).status,
      ).toBe(200);
    expect((await attendant.post(`/api/v1/searchroom/productions/${prods[3].id}/cancel`)).status).toBe(200);
    expect((await attendant.post(`/api/v1/searchroom/visits/${visit.body.data.id}/sign-out`)).status).toBe(200);
  });

  it("needs the Archivist's approval for a restricted record and refuses a closed one", async () => {
    const searcher = await searcherWithPass('Restricted');
    const restricted = await publishedItem(archivist, head, { accessLevel: 'restricted' });
    const closed = await publishedItem(archivist, head, { accessLevel: 'closed', closedUntil: '2090-01-01' });

    const r = await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: restricted.id });
    expect(r.body.data.status).toBe('awaiting_approval');
    expect(
      (await attendant.post(`/api/v1/searchroom/productions/${r.body.data.id}/decision`).send({ action: 'approve' }))
        .status,
    ).toBe(403);
    expect(
      (await archivist.post(`/api/v1/searchroom/productions/${r.body.data.id}/decision`).send({ action: 'refuse' }))
        .status,
    ).toBe(400);
    const ok = await archivist
      .post(`/api/v1/searchroom/productions/${r.body.data.id}/decision`)
      .send({ action: 'approve' });
    expect(ok.body.data.status).toBe('approved');

    const c = await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: closed.id });
    expect(c.status).toBe(409);
    expect(c.body.error.message).toMatch(/closed until 2090-01-01/);
  });

  it('fetches nothing from the repository after the last request time', async () => {
    const searcher = await searcherWithPass('Late');
    const item = await publishedItem(archivist, head);
    await setLastRequestTime('00:00');
    try {
      const today = await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: item.id });
      expect(today.status).toBe(409);
      const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
      expect(
        (await searcher.post('/api/v1/searchroom/me/productions').send({ itemId: item.id, forDate: tomorrow })).status,
      ).toBe(201);
    } finally {
      await setLastRequestTime('23:59');
    }
  });
});

describe('priced requests', () => {
  it('prices a copy from the fees list, needs the Archivist to approve it, and delivers only once paid', async () => {
    const searcher = await loginAs('searcher');
    const item = await publishedItem(archivist, head);
    const req = await searcher.post('/api/v1/requests').send({
      type: 'copy',
      itemIds: [item.id],
      copyDetails: 'Pages 1 to 12',
      pagesA4: 10,
      pagesA3: 2,
      binding: 'comb_small',
      purpose: 'Family history',
    });
    expect(req.status).toBe(201);
    const id = req.body.data.id;
    expect((await attendant.post(`/api/v1/requests/${id}/approve`).send({})).status).toBe(403);
    const approved = await archivist.post(`/api/v1/requests/${id}/approve`).send({});
    expect(approved.status).toBe(200);
    expect(Number(approved.body.data.quoteAmount)).toBe(10 * 2 + 2 * 5 + 5);

    const due = await cashier.get('/api/v1/payments/due');
    expect(due.body.data.requests.some((r) => r.id === id)).toBe(true);
    const deliver = await archivist
      .post(`/api/v1/requests/${id}/deliver`)
      .field('response', 'Your copy')
      .attach('file', Buffer.from('%PDF-1.4\n%%EOF\n'), { filename: 'copy.pdf', contentType: 'application/pdf' });
    expect(deliver.status).toBe(409);
    expect(deliver.body.error.code).toBe('NOT_PAID');
    const paid = await cashier
      .post('/api/v1/payments')
      .send({ refType: 'request', refId: id, amount: 35, method: 'cash' });
    expect(paid.status).toBe(201);
    expect((await models.Request.findByPk(id)).paidAt).not.toBeNull();
  });

  it('asks for a quote before approving research', async () => {
    const searcher = await loginAs('searcher');
    const req = await searcher.post('/api/v1/requests').send({
      type: 'research',
      subject: 'Succession of a stool',
      message: 'Please search the Asanteman Council minutes for references to the Example stool.',
      purpose: 'A family enquiry',
    });
    expect(req.status).toBe(201);
    expect((await archivist.post(`/api/v1/requests/${req.body.data.id}/approve`).send({})).status).toBe(400);
    const approved = await archivist
      .post(`/api/v1/requests/${req.body.data.id}/approve`)
      .send({ quoteAmount: 150, quoteNote: 'About three hours of searching' });
    expect(Number(approved.body.data.quoteAmount)).toBe(150);
  });
});
