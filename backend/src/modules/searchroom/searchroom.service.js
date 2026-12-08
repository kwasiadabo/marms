/**
 * The search room: searchers and their tickets, the visitors' book, and the production of records.
 *
 * The rules come from the archive's own user guide:
 * - A searcher registers and is approved by the Archivist, on proof of identity, before a Searcher's Ticket (a year)
 *   or a Temporary Visitor's Pass (a day) is issued. A ticket or pass is usable once paid for.
 * - A searcher signs the visitors' book on arrival, on a ticket or pass valid that day.
 * - Records are produced to a searcher who is signed in: no more than three at a time, none fetched from the
 *   repository after 15:00. Nothing leaves the search room: each record is issued and returned, with its condition
 *   noted both ways, and a searcher cannot sign out while holding records.
 * - A closed record (thirty-year rule) is not produced; a restricted record needs the Archivist's approval.
 *
 * Ghana keeps Greenwich Mean Time all year, so the server's UTC clock gives the local day and time.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import crypto from 'node:crypto';
import { models, sequelize } from '../../database/models/index.js';
import { badRequest, conflict, forbidden, notFound, validationError } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { getSetting } from '../../services/settings.service.js';
import { openMissing, recordCondition } from '../safeguarding/safeguarding.service.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { notifyPermissionHolders, notifyUsers } from '../../services/notification.service.js';
import { PUBLIC_ROLE } from '../../config/permissions.js';
import { effectiveAccess } from '../items/access.js';
import {
  searcherWorkflow,
  ticketWorkflow,
  productionWorkflow,
  ticketValidOn,
} from '../../workflows/searchroom.workflow.js';

/**
 * Today's date and the time of day, in Ghana (GMT).
 *
 * @param {Date} [now=new Date()]
 * @returns {{ day: string, time: string }} YYYY-MM-DD and HH:MM.
 */
export const clock = (now = new Date()) => ({
  day: now.toISOString().slice(0, 10),
  time: now.toISOString().slice(11, 16),
});

/**
 * The fee for a ticket or pass for a searcher's category.
 *
 * @param {'ticket'|'pass'} kind Searcher's Ticket or Temporary Visitor's Pass.
 * @param {string} category The searcher's category.
 * @returns {Promise<number>}
 */
export async function ticketFee(kind, category) {
  const fees = await getSetting('fees.schedule');
  const table = kind === 'ticket' ? fees.searcherTicket : fees.visitorPass;
  return Number(table?.[category] ?? 0);
}

/**
 * The ticket or pass a searcher can use today, if any.
 *
 * @param {string} userId The searcher.
 * @param {{ transaction?: import('sequelize').Transaction, day?: string }} [options]
 * @returns {Promise<object|null>}
 */
export async function validTicket(userId, { transaction, day = clock().day } = {}) {
  const tickets = await models.SearcherTicket.findAll({
    where: { userId, status: 'active' },
    order: [['validUntil', 'DESC']],
    transaction,
  });
  return tickets.find((t) => ticketValidOn(t, day)) || null;
}

/**
 * Tells whether a person may view the digitised images of a record: staff always; a searcher with a valid ticket or
 * pass when the record is open today, or when it is restricted and the Archivist approved their request for it.
 *
 * @param {object|null} viewer The signed-in person, if any.
 * @param {object} item The record.
 * @returns {Promise<{ allowed: boolean, reason?: 'sign_in'|'ticket'|'closed'|'restricted'|'staff_only' }>}
 */
export async function imageAccess(viewer, item) {
  if (viewer?.permissions?.has('items.read')) return { allowed: true };
  const access = effectiveAccess(item);
  if (access === 'staff_only') return { allowed: false, reason: 'staff_only' };
  if (access === 'closed') return { allowed: false, reason: 'closed' };
  if (!viewer) return { allowed: false, reason: 'sign_in' };
  if (!(await validTicket(viewer.id))) return { allowed: false, reason: 'ticket' };
  if (access === 'restricted') {
    const granted = await models.Production.count({
      where: { userId: viewer.id, itemId: item.id, status: ['approved', 'issued', 'returned'] },
    });
    return granted ? { allowed: true } : { allowed: false, reason: 'restricted' };
  }
  return { allowed: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Searchers

const userAttrs = ['id', 'fullName', 'email'];

/**
 * Saves the searcher's application (their profile), from the portal or at the desk. A rejected searcher who applies
 * again goes back to pending. The Archivists are told of a new application.
 *
 * @param {string} userId The searcher's account.
 * @param {object} data Category, nationality, identity document, institution, phone, address and purpose.
 * @param {object} actor Who saves it: the searcher, or a member of staff at the desk.
 * @returns {Promise<object>} The profile.
 */
export async function saveProfile(userId, data, actor) {
  return sequelize.transaction(async (t) => {
    let profile = await models.SearcherProfile.findOne({ where: { userId }, transaction: t, lock: t.LOCK.UPDATE });
    const isNew = !profile;
    if (isNew)
      profile = await models.SearcherProfile.create({ ...data, userId, status: 'pending' }, { transaction: t });
    else {
      const next = searcherWorkflow.can(profile.status, 'reapply')
        ? searcherWorkflow.next(profile.status, 'reapply')
        : profile.status;
      await profile.update({ ...data, status: next }, { transaction: t });
    }
    await audit(
      {
        action: isNew ? 'searcher.applied' : 'searcher.profile_updated',
        resourceType: 'SearcherProfile',
        resourceId: profile.id,
        after: { category: profile.category, status: profile.status, byStaff: actor.id !== userId },
      },
      { transaction: t },
    );
    if (profile.status === 'pending')
      await notifyPermissionHolders(
        ['searchers.approve'],
        {
          eventType: 'searcher.applied',
          title: 'A searcher has applied to use the archives',
          link: `/staff/searchers/${userId}`,
          entityType: 'User',
          entityId: userId,
        },
        { transaction: t, except: actor.id },
      );
    return profile;
  });
}

/**
 * Registers a walk-in searcher at the desk: an account (so their tickets, visits and productions are kept together)
 * and their profile. Without an email address the account gets a private placeholder address and cannot sign in to
 * the portal until a real one is added.
 *
 * @param {object} data Full name, optional email, and the profile fields.
 * @param {object} staff The member of staff at the desk.
 * @returns {Promise<object>} The new account, with its profile.
 * @throws {AppError} 409 when the email address already has an account.
 */
export async function registerWalkIn({ fullName, email, ...profile }, staff) {
  const address = email?.trim().toLowerCase() || `searcher-${crypto.randomUUID()}@no-email.marms.local`;
  if (await models.User.findOne({ where: { email: address } }))
    throw conflict('An account with this email address already exists. Find the searcher instead.');
  const user = await sequelize.transaction(async (t) => {
    const u = await models.User.create(
      { email: address, fullName, status: 'active', userType: 'member', emailVerifiedAt: email ? null : new Date() },
      { transaction: t },
    );
    const role = await models.Role.findOne({ where: { code: PUBLIC_ROLE }, transaction: t });
    await models.UserRole.create({ userId: u.id, roleId: role.id }, { transaction: t });
    await audit(
      { action: 'searcher.registered_at_desk', resourceType: 'User', resourceId: u.id, after: { fullName } },
      { transaction: t },
    );
    return u;
  });
  await saveProfile(user.id, profile, staff);
  if (staff.permissions.has('searchers.approve')) await decideSearcher(user.id, 'approve', null, staff);
  return getSearcher(user.id);
}

/**
 * Approves, rejects, suspends or reinstates a searcher.
 *
 * @param {string} userId The searcher.
 * @param {'approve'|'reject'|'suspend'|'reinstate'} action The decision.
 * @param {string|null} note Reason (required to reject or suspend).
 * @param {object} staff The Archivist.
 * @returns {Promise<object>} The profile.
 */
export async function decideSearcher(userId, action, note, staff) {
  const def = searcherWorkflow.transitions[action];
  if (!staff.permissions.has(def.perm)) throw forbidden();
  if (def.noteRequired && (!note || note.trim().length < 3)) throw badRequest('Please give a reason');
  return sequelize.transaction(async (t) => {
    const p = await models.SearcherProfile.findOne({ where: { userId }, transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw notFound('Searcher application');
    const from = p.status;
    const to = searcherWorkflow.next(from, action);
    await p.update(
      { status: to, decidedById: staff.id, decidedAt: new Date(), decisionNote: note || null },
      { transaction: t },
    );
    await audit(
      {
        action: `searcher.${action}`,
        resourceType: 'SearcherProfile',
        resourceId: p.id,
        before: { status: from },
        after: { status: to },
        reason: note || undefined,
      },
      { transaction: t },
    );
    await notifyUsers(
      [userId],
      {
        eventType: 'searcher.decided',
        title:
          to === 'approved'
            ? 'You are approved to use the Manhyia Archives'
            : to === 'rejected'
              ? 'Your application to use the archives was not approved'
              : 'Your use of the archives has been suspended',
        body: note || (to === 'approved' ? 'Your ticket or pass is issued at the desk once paid for.' : undefined),
        link: '/my',
        entityType: 'User',
        entityId: userId,
      },
      { transaction: t },
    );
    return p;
  });
}

/**
 * A searcher with their profile, tickets, recent visits and productions.
 *
 * @param {string} userId The searcher.
 * @returns {Promise<object>}
 */
export async function getSearcher(userId) {
  const user = await models.User.findByPk(userId, {
    attributes: ['id', 'fullName', 'email', 'status', 'createdAt'],
    include: [{ model: models.SearcherProfile, as: 'searcherProfile' }],
  });
  if (!user) throw notFound('Searcher');
  const [tickets, visits, productions] = await Promise.all([
    models.SearcherTicket.findAll({ where: { userId }, order: [['createdAt', 'DESC']], limit: 20 }),
    models.SearchRoomVisit.findAll({ where: { userId }, order: [['signedInAt', 'DESC']], limit: 20 }),
    models.Production.findAll({
      where: { userId },
      include: [{ model: models.Item, as: 'item', attributes: ['id', 'title', 'archivalReference', 'referenceCode'] }],
      order: [['createdAt', 'DESC']],
      limit: 50,
    }),
  ]);
  const ticket = await validTicket(userId);
  return {
    ...user.toJSON(),
    hasEmail: !user.email.endsWith('@no-email.marms.local'),
    tickets,
    visits,
    productions,
    validTicket: ticket,
    signedIn: visits.find((v) => !v.signedOutAt && v.signedInAt.toISOString().slice(0, 10) === clock().day) || null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Tickets and passes

/**
 * Issues a Searcher's Ticket (a year) or Temporary Visitor's Pass (today) to an approved searcher, at the fee for
 * their category. It becomes usable when the Cashier records the payment.
 *
 * @param {string} userId The searcher.
 * @param {'ticket'|'pass'} kind Which.
 * @param {object} staff Who issues it.
 * @returns {Promise<object>} The ticket, awaiting payment.
 */
export async function issueTicket(userId, kind, staff) {
  const profile = await models.SearcherProfile.findOne({ where: { userId } });
  if (!profile) throw badRequest('This person has not applied as a searcher yet');
  if (profile.status !== 'approved') throw conflict('Only an approved searcher can be issued a ticket or pass');
  const fee = await ticketFee(kind, profile.category);
  const { day } = clock();
  const until = new Date(`${day}T00:00:00Z`);
  if (kind === 'ticket') until.setUTCFullYear(until.getUTCFullYear() + 1, until.getUTCMonth(), until.getUTCDate() - 1);
  return sequelize.transaction(async (t) => {
    const ticket = await models.SearcherTicket.create(
      {
        number: await nextReference(kind === 'ticket' ? 'TKT' : 'PASS', { transaction: t }),
        userId,
        kind,
        status: 'awaiting_payment',
        validFrom: day,
        validUntil: until.toISOString().slice(0, 10),
        fee,
        issuedById: staff.id,
      },
      { transaction: t },
    );
    await audit(
      {
        action: `ticket.issued`,
        resourceType: 'SearcherTicket',
        resourceId: ticket.id,
        after: { number: ticket.number, kind, fee },
      },
      { transaction: t },
    );
    return ticket;
  });
}

/**
 * Cancels a ticket or pass, with a reason.
 *
 * @param {string} ticketId The ticket.
 * @param {string} reason Why.
 * @param {object} staff Who cancels it.
 * @returns {Promise<object>}
 */
export async function cancelTicket(ticketId, reason, staff) {
  if (!reason || reason.trim().length < 3) throw badRequest('Please give a reason');
  return sequelize.transaction(async (t) => {
    const ticket = await models.SearcherTicket.findByPk(ticketId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!ticket) throw notFound('Ticket');
    const from = ticket.status;
    await ticket.update(
      { status: ticketWorkflow.next(from, 'cancel'), cancelledById: staff.id, cancelReason: reason },
      { transaction: t },
    );
    await audit(
      {
        action: 'ticket.cancelled',
        resourceType: 'SearcherTicket',
        resourceId: ticket.id,
        before: { status: from },
        after: { status: ticket.status },
        reason,
      },
      { transaction: t },
    );
    return ticket;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Visitors' book

/**
 * Signs a searcher in, on a ticket or pass valid today.
 *
 * @param {string} userId The searcher.
 * @param {{ seat?: string }} details Seat, if allocated.
 * @param {object} staff The member of staff at the desk.
 * @returns {Promise<object>} The visit.
 */
export async function signIn(userId, { seat }, staff) {
  const ticket = await validTicket(userId);
  if (!ticket) throw conflict("This searcher has no Searcher's Ticket or Visitor's Pass valid today");
  const { day } = clock();
  const open = await models.SearchRoomVisit.findOne({
    where: { userId, signedOutAt: null, signedInAt: { [Op.gte]: new Date(`${day}T00:00:00Z`) } },
  });
  if (open) throw conflict('This searcher is already signed in');
  const visit = await models.SearchRoomVisit.create({
    userId,
    ticketId: ticket.id,
    signedInAt: new Date(),
    signedInById: staff.id,
    seat: seat || null,
  });
  await audit({
    action: 'searchroom.signed_in',
    resourceType: 'SearchRoomVisit',
    resourceId: visit.id,
    after: { userId, ticket: ticket.number },
  });
  return visit;
}

/**
 * Signs a searcher out. Refused while they still hold records: every record must be returned first.
 *
 * @param {string} visitId The visit.
 * @param {object} staff The member of staff at the desk.
 * @returns {Promise<object>}
 */
export async function signOut(visitId, staff) {
  const visit = await models.SearchRoomVisit.findByPk(visitId);
  if (!visit) throw notFound('Visit');
  if (visit.signedOutAt) throw conflict('This searcher has already signed out');
  const out = await models.Production.count({ where: { userId: visit.userId, status: 'issued' } });
  if (out) throw conflict(`Receive the ${out} record${out === 1 ? '' : 's'} this searcher still holds first`);
  await visit.update({ signedOutAt: new Date(), signedOutById: staff.id });
  await audit({ action: 'searchroom.signed_out', resourceType: 'SearchRoomVisit', resourceId: visit.id });
  return visit;
}

// ---------------------------------------------------------------------------------------------------------------
// Productions

/**
 * Asks for a record to be produced: by a searcher on the portal (for a day ahead, or today), or by staff at the desk
 * on a searcher's behalf. Open records are cleared at once; restricted ones wait for the Archivist. Closed and
 * staff-only records, records not yet available, and requests for today after the last-request time are refused.
 *
 * @param {string} userId The searcher.
 * @param {string} itemId The record.
 * @param {{ forDate?: string, purpose?: string, requestId?: string }} details When, why, and the visit request it
 *   belongs to.
 * @param {object} actor The searcher or the member of staff.
 * @returns {Promise<object>} The production.
 */
export async function requestProduction(userId, itemId, { forDate, purpose, requestId } = {}, actor) {
  const { day, time } = clock();
  const date = forDate || day;
  if (date < day) throw badRequest('Choose today or a later day');
  if (date === day && time >= String(await getSetting('searchRoom.lastRequestTime')))
    throw conflict(
      `Records are not fetched from the repository after ${await getSetting('searchRoom.lastRequestTime')}. Ask for another day.`,
    );
  const profile = await models.SearcherProfile.findOne({ where: { userId } });
  if (profile?.status !== 'approved') throw conflict('Only an approved searcher can ask for records');
  const item = await models.Item.findByPk(itemId);
  if (!item || item.status !== 'published') throw notFound('Record');
  const access = effectiveAccess(item);
  if (access === 'staff_only') throw notFound('Record');
  if (access === 'closed') throw conflict(`This record is closed until ${item.closedUntil} under the thirty-year rule`);
  if (await openMissing(item.id))
    throw conflict('This record cannot be produced at present: it is in the missing register');
  const pending = await models.Production.findOne({
    where: { userId, itemId, status: ['requested', 'awaiting_approval', 'approved', 'issued'] },
  });
  if (pending) throw conflict('This record has already been asked for');
  return sequelize.transaction(async (t) => {
    const p = await models.Production.create(
      { userId, itemId, requestId: requestId || null, forDate: date, purpose: purpose || null, status: 'requested' },
      { transaction: t },
    );
    const step = access === 'restricted' ? 'needs_approval' : 'clear';
    await p.update({ status: productionWorkflow.next(p.status, step) }, { transaction: t });
    await audit(
      {
        action: 'production.requested',
        resourceType: 'Production',
        resourceId: p.id,
        after: { itemId, userId, forDate: date, status: p.status, byStaff: actor.id !== userId },
      },
      { transaction: t },
    );
    if (p.status === 'awaiting_approval')
      await notifyPermissionHolders(
        ['access.approve'],
        {
          eventType: 'production.approval',
          title: `Restricted record asked for: ${item.archivalReference || item.referenceCode}`,
          body: item.title,
          link: '/staff/searchroom',
          entityType: 'Production',
          entityId: p.id,
        },
        { transaction: t, except: actor.id },
      );
    return p;
  });
}

/**
 * Approves or refuses the production of a restricted record. The searcher is told.
 *
 * @param {string} id The production.
 * @param {'approve'|'refuse'} action The decision.
 * @param {string} [reason] Why (required to refuse).
 * @param {object} staff The Archivist.
 * @returns {Promise<object>}
 */
export async function decideProduction(id, action, reason, staff) {
  const def = productionWorkflow.transitions[action];
  if (!staff.permissions.has(def.perm)) throw forbidden();
  if (def.noteRequired && (!reason || reason.trim().length < 3)) throw badRequest('Please give a reason');
  return sequelize.transaction(async (t) => {
    const p = await models.Production.findByPk(id, {
      include: [{ model: models.Item, as: 'item', attributes: ['id', 'title', 'archivalReference'] }],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!p) throw notFound('Production');
    const from = p.status;
    await p.update(
      {
        status: productionWorkflow.next(from, action),
        decidedById: staff.id,
        decidedAt: new Date(),
        refusalReason: action === 'refuse' ? reason : null,
      },
      { transaction: t },
    );
    await audit(
      {
        action: `production.${action}`,
        resourceType: 'Production',
        resourceId: p.id,
        before: { status: from },
        after: { status: p.status },
        reason,
      },
      { transaction: t },
    );
    await notifyUsers(
      [p.userId],
      {
        eventType: 'production.decided',
        title:
          `${action === 'approve' ? 'Approved' : 'Not approved'}: ${p.item.archivalReference || ''} ${p.item.title}`
            .trim()
            .slice(0, 200),
        body: action === 'refuse' ? reason : 'The record will be produced to you in the search room.',
        link: '/my',
        entityType: 'Production',
        entityId: p.id,
      },
      { transaction: t },
    );
    return p;
  });
}

/**
 * Issues a record to a searcher at their seat: they must be signed in today, hold fewer than the most records
 * allowed at once, and the record must not be out to someone else.
 *
 * @param {string} id The production.
 * @param {{ condition?: string, notes?: string }} details Condition of the record as it goes out.
 * @param {object} staff The member of staff at the desk.
 * @returns {Promise<object>}
 */
export async function issueProduction(id, { condition, notes }, staff) {
  return sequelize.transaction(async (t) => {
    const p = await models.Production.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw notFound('Production');
    productionWorkflow.assert(
      p.status,
      'issue',
      p.status === 'awaiting_approval' ? "This restricted record is waiting for the Archivist's approval" : undefined,
    );
    const { day } = clock();
    const visit = await models.SearchRoomVisit.findOne({
      where: { userId: p.userId, signedOutAt: null, signedInAt: { [Op.gte]: new Date(`${day}T00:00:00Z`) } },
      transaction: t,
    });
    if (!visit) throw conflict("Sign the searcher in to the visitors' book first");
    const max = Number(await getSetting('searchRoom.maxFilesOut'));
    const holding = await models.Production.count({ where: { userId: p.userId, status: 'issued' }, transaction: t });
    if (holding >= max)
      throw conflict(`A searcher may hold no more than ${max} records at a time. Receive one back first.`);
    const elsewhere = await models.Production.findOne({
      where: { itemId: p.itemId, status: 'issued', id: { [Op.ne]: p.id } },
      transaction: t,
    });
    if (elsewhere) throw conflict('This record is out to another searcher');
    if (await openMissing(p.itemId, { transaction: t }))
      throw conflict('This record is in the missing register. Close the entry once it is found.');
    await p.update(
      {
        status: productionWorkflow.next(p.status, 'issue'),
        visitId: visit.id,
        issuedById: staff.id,
        issuedAt: new Date(),
        conditionOut: condition || null,
        notes: notes || p.notes,
      },
      { transaction: t },
    );
    await audit(
      {
        action: 'production.issued',
        resourceType: 'Production',
        resourceId: p.id,
        after: { itemId: p.itemId, userId: p.userId, condition },
      },
      { transaction: t },
    );
    if (condition)
      await recordCondition(p.itemId, { condition, notes, source: 'issue', productionId: p.id }, staff, {
        transaction: t,
      });
    return p;
  });
}

/**
 * Receives a record back from a searcher, noting its condition. A change for the worse is recorded in the audit
 * trail, for the Archivist to follow up.
 *
 * @param {string} id The production.
 * @param {{ condition?: string, notes?: string }} details Condition as it comes back.
 * @param {object} staff The member of staff at the desk.
 * @returns {Promise<object>}
 */
export async function returnProduction(id, { condition, notes }, staff) {
  return sequelize.transaction(async (t) => {
    const p = await models.Production.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw notFound('Production');
    await p.update(
      {
        status: productionWorkflow.next(p.status, 'return'),
        returnedById: staff.id,
        returnedAt: new Date(),
        conditionIn: condition || null,
        notes: notes || p.notes,
      },
      { transaction: t },
    );
    if (condition)
      await recordCondition(p.itemId, { condition, notes, source: 'return', productionId: p.id }, staff, {
        transaction: t,
      });
    const worse =
      condition === 'damaged' ||
      (p.conditionOut && condition && condition !== p.conditionOut && ['poor', 'damaged'].includes(condition));
    await audit(
      {
        action: worse ? 'production.returned_damaged' : 'production.returned',
        resourceType: 'Production',
        resourceId: p.id,
        before: { condition: p.conditionOut },
        after: { condition },
        reason: notes || undefined,
      },
      { transaction: t },
    );
    if (worse)
      await notifyPermissionHolders(
        ['stock.audit'],
        {
          eventType: 'production.damaged',
          title: 'A record came back from the search room in worse condition',
          body: notes || undefined,
          link: `/staff/items/${p.itemId}`,
          entityType: 'Item',
          entityId: p.itemId,
        },
        { transaction: t },
      );
    return p;
  });
}

/**
 * Cancels a production not yet issued: the searcher's own, or any by staff at the desk.
 *
 * @param {string} id The production.
 * @param {object} actor The searcher or the member of staff.
 * @returns {Promise<object>}
 */
export async function cancelProduction(id, actor) {
  const p = await models.Production.findByPk(id);
  if (!p) throw notFound('Production');
  if (p.userId !== actor.id && !actor.permissions.has('searchroom.desk')) throw forbidden();
  const from = p.status;
  await p.update({ status: productionWorkflow.next(from, 'cancel') });
  await audit({
    action: 'production.cancelled',
    resourceType: 'Production',
    resourceId: p.id,
    before: { status: from },
    after: { status: p.status },
  });
  return p;
}

/**
 * The desk for a day: the visitors' book, the records waiting to be issued, the records out, and restricted records
 * waiting for approval. Records still out after closing time are flagged.
 *
 * @param {string} [day] YYYY-MM-DD; today by default.
 * @returns {Promise<object>}
 */
export async function desk(day = clock().day) {
  const start = new Date(`${day}T00:00:00Z`);
  const end = new Date(start.getTime() + 86400_000);
  const itemAttrs = ['id', 'title', 'archivalReference', 'referenceCode', 'accessLevel', 'shelfId'];
  const prodInclude = [
    {
      model: models.Item,
      as: 'item',
      attributes: itemAttrs,
      include: [{ model: models.Shelf, as: 'shelf', attributes: ['id', 'name'] }],
    },
    { model: models.User, as: 'user', attributes: userAttrs },
  ];
  const [visits, waiting, out, approvals] = await Promise.all([
    models.SearchRoomVisit.findAll({
      where: { signedInAt: { [Op.gte]: start, [Op.lt]: end } },
      include: [
        { model: models.User, as: 'user', attributes: userAttrs },
        { model: models.SearcherTicket, as: 'ticket', attributes: ['id', 'number', 'kind', 'validUntil'] },
      ],
      order: [['signedInAt', 'DESC']],
    }),
    models.Production.findAll({
      where: { status: 'approved', forDate: { [Op.lte]: day } },
      include: prodInclude,
      order: [['createdAt', 'ASC']],
    }),
    models.Production.findAll({ where: { status: 'issued' }, include: prodInclude, order: [['issuedAt', 'ASC']] }),
    models.Production.findAll({
      where: { status: 'awaiting_approval' },
      include: prodInclude,
      order: [['createdAt', 'ASC']],
    }),
  ]);
  const { time } = clock();
  const closing = String(await getSetting('searchRoom.closingTime'));
  const missing = new Set(
    (
      await models.MissingRecord.findAll({
        where: { status: 'open', itemId: [...new Set(waiting.map((p) => p.itemId))] },
        attributes: ['itemId'],
      })
    ).map((m) => m.itemId),
  );
  return {
    day,
    closingTime: closing,
    pastClosing: day === clock().day && time >= closing,
    visits,
    waiting: waiting.map((p) => ({ ...p.toJSON(), missing: missing.has(p.itemId) })),
    out,
    approvals,
    maxFilesOut: Number(await getSetting('searchRoom.maxFilesOut')),
    lastRequestTime: String(await getSetting('searchRoom.lastRequestTime')),
  };
}

/**
 * Throws when a searcher may not see a record's details (used before showing productions to their owner).
 *
 * @param {object} p The production.
 * @param {object} user The viewer.
 * @returns {void}
 */
export function assertOwnOrDesk(p, user) {
  if (p.userId !== user.id && !user.permissions.has('searchroom.desk')) throw forbidden();
}

export { validationError };
