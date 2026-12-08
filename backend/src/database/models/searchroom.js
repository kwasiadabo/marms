/**
 * Sequelize models for the search room and its money: who may use the archive, who came in, what they saw, and what
 * they paid.
 *
 * - A SearcherProfile holds what the Archivist needs to approve someone as a searcher: category (which decides the
 *   fees), nationality, identity document, institution and purpose of research.
 * - A SearcherTicket is a Searcher's Ticket (a year) or a Temporary Visitor's Pass (a day), issued once paid.
 * - A SearchRoomVisit is one line of the visitors' book: a searcher signed in and out, on a ticket or pass.
 * - A Production is one record asked for by a searcher and brought to them in the search room: approved by the
 *   Archivist when the record is restricted, then issued and returned, with its condition noted each way.
 * - A Payment is money received by the Cashier, in cash or by MoMo, with its receipt number; it can be voided with a
 *   reason, never deleted.
 *
 * @author Kwasi Adabo Boakye
 */

import { pk, fk, str, req, text, date, dateOnly, dec, status, enumStr } from './_helpers.js';

export const SEARCHER_CATEGORIES = ['ghanaian', 'non_ghanaian', 'ghanaian_student', 'non_ghanaian_student'];
export const ID_TYPES = ['ghana_card', 'passport', 'student_id', 'drivers_licence', 'voter_id', 'other'];
export const SEARCHER_STATUSES = ['pending', 'approved', 'rejected', 'suspended'];
export const TICKET_KINDS = ['ticket', 'pass'];
export const TICKET_STATUSES = ['awaiting_payment', 'active', 'cancelled'];
export const PRODUCTION_STATUSES = [
  'requested',
  'awaiting_approval',
  'approved',
  'refused',
  'issued',
  'returned',
  'cancelled',
];
export const PAYMENT_PURPOSES = [
  'searcher_ticket',
  'visitor_pass',
  'copies',
  'certification',
  'research',
  'binding',
  'other',
];
export const PAYMENT_METHODS = ['cash', 'momo'];
export const MOMO_NETWORKS = ['mtn', 'telecel', 'airteltigo'];
export const CONDITIONS_AT_DESK = ['good', 'fair', 'poor', 'fragile', 'damaged'];

/**
 * Defines the search-room models on the given connection.
 *
 * @param {import('sequelize').Sequelize} sequelize Connection to define the models on.
 * @returns {Record<string, import('sequelize').ModelStatic>}
 */
export default function defineSearchRoom(sequelize) {
  const SearcherProfile = sequelize.define(
    'SearcherProfile',
    {
      id: pk(),
      userId: fk(false),
      category: status(SEARCHER_CATEGORIES, 'ghanaian'),
      nationality: str(120),
      idType: enumStr(ID_TYPES),
      idNumber: str(120),
      institution: str(255),
      phone: str(40),
      address: str(500),
      purpose: str(2000),
      status: status(SEARCHER_STATUSES, 'pending'),
      decidedById: fk(),
      decidedAt: date(),
      decisionNote: str(1000),
    },
    { version: true, indexes: [{ unique: true, fields: ['userId'] }, { fields: ['status'] }] },
  );

  const SearcherTicket = sequelize.define(
    'SearcherTicket',
    {
      id: pk(),
      number: req(40),
      userId: fk(false),
      kind: status(TICKET_KINDS, 'pass'),
      status: status(TICKET_STATUSES, 'awaiting_payment'),
      validFrom: dateOnly(),
      validUntil: dateOnly(),
      fee: dec(10, 2),
      paymentId: fk(),
      issuedById: fk(),
      cancelledById: fk(),
      cancelReason: str(1000),
    },
    {
      indexes: [{ unique: true, fields: ['number'] }, { fields: ['userId'] }, { fields: ['status', 'validUntil'] }],
    },
  );

  const SearchRoomVisit = sequelize.define(
    'SearchRoomVisit',
    {
      id: pk(),
      userId: fk(false),
      ticketId: fk(),
      signedInAt: date(),
      signedOutAt: date(),
      signedInById: fk(),
      signedOutById: fk(),
      seat: str(40),
      notes: str(1000),
    },
    { indexes: [{ fields: ['userId'] }, { fields: ['signedInAt'] }] },
  );

  const Production = sequelize.define(
    'Production',
    {
      id: pk(),
      userId: fk(false),
      itemId: fk(false),
      visitId: fk(),
      requestId: fk(),
      status: status(PRODUCTION_STATUSES, 'requested'),
      forDate: dateOnly(),
      purpose: str(1000),
      decidedById: fk(),
      decidedAt: date(),
      refusalReason: str(1000),
      issuedById: fk(),
      issuedAt: date(),
      conditionOut: enumStr(CONDITIONS_AT_DESK),
      returnedById: fk(),
      returnedAt: date(),
      conditionIn: enumStr(CONDITIONS_AT_DESK),
      notes: str(2000),
    },
    {
      indexes: [{ fields: ['userId', 'status'] }, { fields: ['itemId', 'status'] }, { fields: ['status', 'forDate'] }],
    },
  );

  const Payment = sequelize.define(
    'Payment',
    {
      id: pk(),
      receiptNumber: req(40),
      payerUserId: fk(),
      payerName: req(255),
      purpose: status(PAYMENT_PURPOSES, 'other'),
      description: str(1000),
      amount: dec(10, 2, { allowNull: false }),
      method: status(PAYMENT_METHODS, 'cash'),
      momoNetwork: enumStr(MOMO_NETWORKS),
      momoNumber: str(30),
      momoReference: str(80),
      receivedById: fk(false),
      receivedAt: date(),
      refType: str(40),
      refId: fk(),
      voidedAt: date(),
      voidedById: fk(),
      voidReason: str(1000),
      notes: text(),
    },
    {
      indexes: [
        { unique: true, fields: ['receiptNumber'] },
        { fields: ['receivedAt'] },
        { fields: ['refType', 'refId'] },
        { fields: ['payerUserId'] },
        { fields: ['momoReference'] },
      ],
    },
  );

  return { SearcherProfile, SearcherTicket, SearchRoomVisit, Production, Payment };
}
