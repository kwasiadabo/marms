/**
 * Requests from registered searchers, and how staff handle them.
 *
 * - Visit: the searcher chooses up to the configured number of records and a day at least the configured number of
 *   days ahead. Staff approve it with a date and time (or decline with a reason); the records are then produced at the
 *   desk on that day, and the visit is completed once everything is back.
 * - Copy and certification: pages at A4 and A3 and binding, for records that allow copies; certification adds the
 *   authentication fee. Approval prices the request from the fees list.
 * - Research: for people who cannot visit; staff approve it with a quote.
 * - Enquiry: a question, optionally about particular records. Staff answer it, which completes the request.
 *
 *   submitted ─▶ approved ─▶ completed          (visit; copy, certification and research once paid and delivered)
 *   submitted ─▶ completed                      (enquiry, answered)
 *   submitted/approved ─▶ declined | cancelled  (staff decline; searcher cancels)
 *
 * A priced request is paid at the Cashier and cannot be delivered before it is paid. Searchers see only their own
 * requests and never staff-only notes. Every step is audited, and the other party is notified.
 *
 * @author Kwasi Adabo Boakye
 */

import fs from 'node:fs';
import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { audit } from '../../services/audit.service.js';
import { getSetting } from '../../services/settings.service.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { notifyPermissionHolders, notifyUsers } from '../../services/notification.service.js';
import { storage, buildKey } from '../../services/storage/index.js';
import { detectType, sha256File } from '../../services/upload.service.js';
import { scanFile } from '../../integrations/clamav.js';
import { badRequest, conflict, forbidden, notFound, AppError } from '../../utils/errors.js';
import { containsPattern } from '../../utils/search.js';
import { PUBLIC_WHERE } from '../public/public.service.js';
import {
  requestWorkflow,
  requestCan,
  isOpen,
  visitItemWorkflow,
  visitItemState,
} from '../../workflows/request.workflow.js';
import { requestProduction } from '../searchroom/searchroom.service.js';

const userAttrs = ['id', 'fullName', 'email'];
export const COPY_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/tiff'];

/**
 * Whether the user handles requests (staff) rather than making them.
 *
 * @param {object} user The principal.
 * @returns {boolean}
 */
const isStaff = (user) => user.permissions.has('requests.manage');

/**
 * Loads a request the user may see: their own, or any request for staff who handle requests. Others get 404, so
 * the existence of other people's requests is not revealed.
 *
 * @param {string} id Identifier of the request.
 * @param {object} user The principal.
 * @param {object} [options] Extra Sequelize options.
 * @returns {Promise<object>}
 */
export async function getRequestOr404(id, user, options = {}) {
  const r = await models.Request.findByPk(id, options);
  if (!r || (!isStaff(user) && r.requesterId !== user.id)) throw notFound('Request');
  return r;
}

/**
 * Returns a request with its items, messages and the actions the user may take. Members do not see internal notes.
 *
 * @param {string} id Identifier of the request.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function getRequestDetail(id, user) {
  await getRequestOr404(id, user);
  const staff = isStaff(user);
  const r = await models.Request.findByPk(id, {
    attributes: { exclude: ['deliveredFileKey'] },
    include: [
      { model: models.User, as: 'requester', attributes: staff ? [...userAttrs, 'phone', 'affiliation'] : userAttrs },
      { model: models.User, as: 'handledBy', attributes: ['id', 'fullName'] },
      {
        model: models.RequestItem,
        as: 'requestItems',
        include: [
          {
            model: models.Item,
            as: 'item',
            attributes: staff
              ? ['id', 'referenceCode', 'title', 'itemType', 'status', 'accessLevel', 'callNumber']
              : ['id', 'referenceCode', 'title', 'itemType'],
            include: staff ? [{ model: models.Shelf, as: 'shelf', attributes: ['id', 'name'] }] : [],
          },
          { model: models.User, as: 'issuedBy', attributes: ['id', 'fullName'] },
          { model: models.User, as: 'returnedBy', attributes: ['id', 'fullName'] },
        ],
      },
      {
        model: models.RequestMessage,
        as: 'messages',
        required: false,
        where: staff ? undefined : { internal: false },
        include: [{ model: models.User, as: 'author', attributes: ['id', 'fullName', 'userType'] }],
      },
    ],
    order: [[{ model: models.RequestMessage, as: 'messages' }, 'createdAt', 'ASC']],
  });
  const data = r.toJSON();
  data.hasDeliveredCopy = Boolean(r.deliveredFilename);
  data.availableActions = availableActions(r, user);
  return data;
}

/**
 * Lists the actions the user may take on a request now.
 *
 * @param {object} r The request.
 * @param {object} user The principal.
 * @returns {string[]}
 */
export function availableActions(r, user) {
  const out = [];
  if (isOpen(r)) out.push('message');
  if (r.requesterId === user.id && requestCan(r, 'cancel')) out.push('cancel');
  if (!isStaff(user)) return out;
  if (requestCan(r, 'approve')) out.push('approve');
  if (requestCan(r, 'decline')) out.push('decline');
  // Records for an approved visit are produced at the search-room desk; the visit is then completed.
  if (requestCan(r, 'complete')) out.push('complete');
  if (requestCan(r, 'deliver')) out.push('deliver');
  if (requestCan(r, 'answer')) out.push('answer');
  return out;
}

/**
 * Checks that the requested items exist, are public and allow what is asked.
 *
 * @param {string[]} itemIds Requested items.
 * @param {string} type Request type.
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<object[]>} The items.
 * @throws {AppError} 400 when an item is not available.
 */
async function loadRequestableItems(itemIds, type, transaction) {
  const unique = [...new Set(itemIds)];
  if (!unique.length) return [];
  const rows = await models.Item.findAll({ where: { id: unique, ...PUBLIC_WHERE }, transaction });
  if (rows.length !== unique.length) throw badRequest('One or more of the chosen records is not available');
  if (type === 'copy' || type === 'certification') {
    const blocked = rows.filter((i) => !i.copiesAllowed);
    if (blocked.length) throw badRequest(`Copies cannot be made of ${blocked.map((i) => i.referenceCode).join(', ')}`);
  }
  return rows;
}

/**
 * Creates a request for the signed-in member and notifies the staff who handle requests.
 *
 * @param {object} data Validated request details.
 * @param {object} user The principal.
 * @returns {Promise<object>} The new request.
 * @throws {AppError} 400 when items are unavailable, too many are asked for, or the visit date is too soon.
 */
export async function createRequest(data, user) {
  if (data.type === 'visit') {
    const max = Number(await getSetting('readingRoom.maxItemsPerVisit')) || 10;
    if (new Set(data.itemIds).size > max) throw badRequest(`You can ask to see at most ${max} records in one visit`);
    const notice = Number(await getSetting('readingRoom.minNoticeDays')) || 0;
    const earliest = new Date();
    earliest.setUTCHours(0, 0, 0, 0);
    earliest.setUTCDate(earliest.getUTCDate() + notice);
    if (new Date(`${data.preferredDate}T00:00:00Z`) < earliest)
      throw badRequest(`Choose a day at least ${notice} day${notice === 1 ? '' : 's'} from today`);
  }
  const request = await sequelize.transaction(async (t) => {
    const items = await loadRequestableItems(data.itemIds, data.type, t);
    const referenceNumber = await nextReference('REQ', { transaction: t });
    const r = await models.Request.create(
      {
        referenceNumber,
        type: data.type,
        status: 'submitted',
        requesterId: user.id,
        subject: data.subject ?? null,
        message: data.message ?? null,
        purpose: data.purpose ?? null,
        preferredDate: data.preferredDate ?? null,
        preferredTime: data.preferredTime ?? null,
        copyDetails: data.copyDetails ?? null,
        copyFormat: data.copyFormat ?? null,
        pagesA4: data.pagesA4 ?? 0,
        pagesA3: data.pagesA3 ?? 0,
        binding: data.binding ?? null,
      },
      { transaction: t },
    );
    for (const item of items) await models.RequestItem.create({ requestId: r.id, itemId: item.id }, { transaction: t });
    await audit(
      {
        action: 'request.create',
        resourceType: 'Request',
        resourceId: r.id,
        after: { referenceNumber, type: data.type, items: items.map((i) => i.referenceCode) },
      },
      { transaction: t },
    );
    const labels = { visit: 'Visit request', copy: 'Copy request', enquiry: 'Enquiry' };
    await notifyPermissionHolders(
      ['requests.manage'],
      {
        eventType: 'request.submitted',
        title: `${labels[data.type]} ${referenceNumber} from ${user.fullName}`,
        body: data.subject || data.purpose || '',
        link: `/staff/requests/${r.id}`,
        entityType: 'Request',
        entityId: r.id,
      },
      { transaction: t, except: user.id },
    );
    return r;
  });
  return request;
}

/**
 * Lists requests: a member's own, or all requests for staff, with filters.
 *
 * @param {object} query Validated query: type, status, scheduledOn, q, page, pageSize, sort, order.
 * @param {object} user The principal.
 * @param {{ mine?: boolean }} [options] Only the user's own requests.
 * @returns {Promise<{ rows: object[], count: number, openCounts: Record<string, number> }>}
 */
export async function listRequests(query, user, { mine = false } = {}) {
  const where = {};
  if (mine || !isStaff(user)) where.requesterId = user.id;
  if (query.type) where.type = query.type;
  if (query.status) where.status = query.status;
  if (query.scheduledOn) {
    const start = new Date(`${query.scheduledOn}T00:00:00Z`);
    where.scheduledFor = { [Op.gte]: start, [Op.lt]: new Date(start.getTime() + 86400_000) };
  }
  const include = [{ model: models.User, as: 'requester', attributes: ['id', 'fullName', 'email'] }];
  if (query.q) {
    const like = { [Op.like]: containsPattern(query.q) };
    where[Op.or] = [
      { referenceNumber: like },
      { subject: like },
      { '$requester.fullName$': like },
      { '$requester.email$': like },
    ];
  }
  const sortable = ['createdAt', 'updatedAt', 'scheduledFor', 'preferredDate', 'referenceNumber', 'status'];
  const result = await models.Request.findAndCountAll({
    where,
    include,
    attributes: { exclude: ['deliveredFileKey', 'message'] },
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
    order: [[sortable.includes(query.sort) ? query.sort : 'createdAt', query.order === 'asc' ? 'ASC' : 'DESC']],
    subQuery: false,
  });
  const ids = result.rows.map((r) => r.id);
  const counts = ids.length
    ? await models.RequestItem.findAll({
        where: { requestId: ids },
        attributes: ['requestId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
        group: ['requestId'],
        raw: true,
      })
    : [];
  const byRequest = Object.fromEntries(counts.map((c) => [c.requestId, Number(c.n)]));
  let openCounts = {};
  if (isStaff(user) && !mine) {
    const open = await models.Request.findAll({
      where: { status: 'submitted' },
      attributes: ['type', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      group: ['type'],
      raw: true,
    });
    openCounts = Object.fromEntries(open.map((o) => [o.type, Number(o.n)]));
  }
  return {
    rows: result.rows.map((r) => ({ ...r.toJSON(), itemCount: byRequest[r.id] ?? 0 })),
    count: result.count,
    openCounts,
  };
}

/**
 * Notifies the member that their request has changed.
 *
 * @param {object} r The request.
 * @param {string} title Notification title.
 * @param {string} [body] Notification text.
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<void>}
 */
const notifyRequester = (r, title, body, transaction) =>
  notifyUsers(
    [r.requesterId],
    { eventType: 'request.updated', title, body, link: `/my/requests/${r.id}`, entityType: 'Request', entityId: r.id },
    { transaction },
  );

/**
 * Takes a staff decision or a member's cancellation on a request, with the shared checks: the request is locked,
 * the request workflow must allow the step for this request's status and type (and `allowed`, when given, any
 * further condition), the new status comes from the workflow, and the step is audited.
 *
 * @param {string} id Identifier of the request.
 * @param {object} user The principal.
 * @param {{ action: string, transition?: (r: object) => string, allowed?: (r: object) => boolean,
 *   apply: (r: object, t: object) => Promise<object|void> }} step What to do. `transition` names the workflow step
 *   when it differs from `action` (completing an enquiry is answering it).
 * @returns {Promise<object>} The request.
 */
async function step(id, user, { action, transition = () => action, allowed = () => true, apply }) {
  return sequelize.transaction(async (t) => {
    const r = await getRequestOr404(id, user, { transaction: t, lock: t.LOCK.UPDATE });
    const move = transition(r);
    if (!requestCan(r, move) || !allowed(r))
      throw new AppError(409, 'INVALID_TRANSITION', 'This request cannot be changed in that way now');
    const before = { status: r.status };
    const to = requestWorkflow.next(r.status, move);
    const extra = (await apply(r, t)) || {};
    r.status = to;
    await r.save({ transaction: t });
    await audit(
      {
        action: `request.${action}`,
        resourceType: 'Request',
        resourceId: r.id,
        before,
        after: { status: r.status, ...extra },
        reason: r.staffResponse && action !== 'cancel' ? r.staffResponse : undefined,
      },
      { transaction: t },
    );
    return r;
  });
}

/**
 * Prices a copy or certification request from the fees list: pages at A4 and A3, binding, and for certification the
 * authentication fee.
 *
 * @param {object} r The request.
 * @returns {Promise<number>} Amount in Ghana cedis.
 */
export async function priceFor(r) {
  const fees = await getSetting('fees.schedule');
  const binding =
    { comb_small: fees.bindingCombSmall, comb_large: fees.bindingCombLarge, full: fees.bindingFull }[r.binding] || 0;
  const copies = (r.pagesA4 || 0) * fees.copyA4 + (r.pagesA3 || 0) * fees.copyA3 + Number(binding);
  return Math.round((copies + (r.type === 'certification' ? fees.authentication : 0)) * 100) / 100;
}

/**
 * Approves a visit (with its date and time) or a copy request.
 *
 * @param {string} id Identifier of the request.
 * @param {{ scheduledFor?: string, response?: string }} input Visit date and time, and a note for the member.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export function approveRequest(id, { scheduledFor, response, quoteAmount, quoteNote }, user) {
  return step(id, user, {
    action: 'approve',
    apply: async (r, t) => {
      // Copies and certified copies need the Archivist's approval, who may refuse a copy that would damage a record.
      if (['copy', 'certification'].includes(r.type) && !user.permissions.has('access.approve'))
        throw forbidden('Copies and certified copies are approved by the Archivist');
      if (r.type === 'research' && quoteAmount === undefined)
        throw badRequest('Give the quote for this research (0 if there is no charge)');
      if (['copy', 'certification', 'research'].includes(r.type)) {
        r.quoteAmount = quoteAmount !== undefined ? quoteAmount : await priceFor(r);
        r.quoteNote = quoteNote ?? null;
      }
      if (r.type === 'visit') {
        if (!scheduledFor) throw badRequest('Choose the date and time of the visit');
        if (new Date(scheduledFor) < new Date()) throw badRequest('The visit must be in the future');
        r.scheduledFor = new Date(scheduledFor);
      }
      Object.assign(r, {
        staffResponse: response ?? r.staffResponse,
        handledById: user.id,
        decidedAt: new Date(),
      });
      const when = r.scheduledFor
        ? ` Your visit is booked for ${r.scheduledFor.toUTCString().replace(/:00 GMT$/, ' GMT')}.`
        : Number(r.quoteAmount) > 0
          ? ` The amount due is GH¢${Number(r.quoteAmount).toFixed(2)}, payable at the Cashier in cash or by MoMo.`
          : ' We are preparing it.';
      await notifyRequester(r, `Request ${r.referenceNumber} approved`, `${response || ''}${when}`.trim(), t);
      return { scheduledFor: r.scheduledFor, quoteAmount: r.quoteAmount };
    },
  });
}

/**
 * Declines a request with a reason shown to the member.
 *
 * @param {string} id Identifier of the request.
 * @param {{ response: string }} input The reason.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export function declineRequest(id, { response }, user) {
  return step(id, user, {
    action: 'decline',
    apply: async (r, t) => {
      const issued = await models.RequestItem.count({
        where: { requestId: r.id, issuedAt: { [Op.ne]: null }, returnedAt: null },
        transaction: t,
      });
      if (issued) throw conflict('Record the return of every issued record first');
      Object.assign(r, { staffResponse: response, handledById: user.id, decidedAt: new Date() });
      await notifyRequester(r, `Request ${r.referenceNumber} declined`, response, t);
    },
  });
}

/**
 * Cancels the member's own request.
 *
 * @param {string} id Identifier of the request.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export function cancelRequest(id, user) {
  return step(id, user, {
    action: 'cancel',
    allowed: (r) => r.requesterId === user.id,
    apply: async (r, t) => {
      const issued = await models.RequestItem.count({
        where: { requestId: r.id, issuedAt: { [Op.ne]: null } },
        transaction: t,
      });
      if (issued) throw conflict('This visit has already started and can no longer be cancelled');
      await notifyPermissionHolders(
        ['requests.manage'],
        {
          eventType: 'request.updated',
          title: `Request ${r.referenceNumber} cancelled by ${user.fullName}`,
          link: `/staff/requests/${r.id}`,
          entityType: 'Request',
          entityId: r.id,
        },
        { transaction: t, except: user.id },
      );
    },
  });
}

/**
 * Completes a visit (every issued item must be back) or answers an enquiry (the answer is required).
 *
 * @param {string} id Identifier of the request.
 * @param {{ response?: string }} input The answer, or a closing note for a visit.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export function completeRequest(id, { response }, user) {
  return step(id, user, {
    action: 'complete',
    transition: (r) => (r.type === 'enquiry' ? 'answer' : 'complete'),
    apply: async (r, t) => {
      if (r.type === 'enquiry' && !response) throw badRequest('Write the answer to the enquiry');
      if (r.type === 'visit') {
        const out = await models.RequestItem.count({
          where: { requestId: r.id, issuedAt: { [Op.ne]: null }, returnedAt: null },
          transaction: t,
        });
        if (out) throw conflict('Record the return of every issued record first');
      }
      Object.assign(r, {
        staffResponse: response ?? r.staffResponse,
        handledById: user.id,
        completedAt: new Date(),
      });
      await notifyRequester(
        r,
        r.type === 'enquiry' ? `Answer to your enquiry ${r.referenceNumber}` : `Visit ${r.referenceNumber} completed`,
        response || 'Thank you for visiting the search room.',
        t,
      );
    },
  });
}

/**
 * Records that a requested item was handed to the member in the reading room, or that it came back.
 *
 * @param {string} id Identifier of the request.
 * @param {string} itemId Identifier of the item.
 * @param {'issue'|'return'} what Which event to record.
 * @param {object} user The principal.
 * @returns {Promise<object>} The request item.
 * @throws {AppError} 409 when the visit is not approved, the item is already issued elsewhere, or the step was
 *   already recorded.
 */
export async function issueOrReturn(id, itemId, what, user) {
  return sequelize.transaction(async (t) => {
    const r = await getRequestOr404(id, user, { transaction: t, lock: t.LOCK.UPDATE });
    if (!requestCan(r, 'complete')) throw conflict('Records can only be issued for an approved visit');
    const ri = await models.RequestItem.findOne({ where: { requestId: id, itemId }, transaction: t });
    if (!ri) throw notFound('Record on this request');
    const state = visitItemState(ri);
    visitItemWorkflow.assert(
      state,
      what,
      what === 'issue'
        ? 'This record has already been issued'
        : state === 'waiting'
          ? 'This record has not been issued'
          : 'The return of this record has already been recorded',
    );
    if (what === 'issue') {
      const elsewhere = await models.RequestItem.findOne({
        where: { itemId, issuedAt: { [Op.ne]: null }, returnedAt: null, requestId: { [Op.ne]: id } },
        transaction: t,
      });
      if (elsewhere) throw conflict('This record is already out to another reader');
      await ri.update({ issuedAt: new Date(), issuedById: user.id }, { transaction: t });
    } else {
      await ri.update({ returnedAt: new Date(), returnedById: user.id }, { transaction: t });
    }
    await audit(
      { action: `request.item_${what}`, resourceType: 'Request', resourceId: id, metadata: { itemId } },
      { transaction: t },
    );
    return ri;
  });
}

/**
 * Delivers a copy: the file is checked (type, malware), stored, and the request completed. The member can then
 * download it from their account.
 *
 * @param {string} id Identifier of the request.
 * @param {{ path: string, originalname: string, size: number }} file The uploaded file from Multer.
 * @param {{ response?: string }} input A note for the member.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 * @throws {AppError} 400 for a file of the wrong type or one that fails the malware scan.
 */
export async function deliverCopy(id, file, { response }, user) {
  const existing = await getRequestOr404(id, user);
  if (requestCan(existing, 'deliver') && Number(existing.quoteAmount) > 0 && !existing.paidAt)
    throw new AppError(409, 'NOT_PAID', 'This request has not been paid for yet');
  if (!requestCan(existing, 'deliver'))
    throw new AppError(409, 'INVALID_TRANSITION', 'A copy can only be delivered for an approved copy request');
  const { mediaType } = await detectType(file.path);
  if (!COPY_TYPES.includes(mediaType)) throw badRequest('Deliver the copy as a PDF, JPEG, PNG or TIFF file');
  const scan = await scanFile(file.path);
  if (scan.status === 'infected') throw badRequest('The file failed the malware scan');
  if (scan.status === 'error') throw badRequest('The malware scanner could not be reached. Try again shortly.');
  const sha256 = await sha256File(file.path);
  const key = buildKey('copies', file.originalname);
  await storage.put(key, fs.createReadStream(file.path));
  try {
    return await deliverStep(id, user, { key, file, mediaType, sha256, response });
  } catch (err) {
    // The request did not change (for example someone else completed it first), so the stored copy is not needed.
    await storage.remove(key);
    throw err;
  }
}

/**
 * Completes a copy request with an already stored file.
 *
 * @param {string} id Identifier of the request.
 * @param {object} user The principal.
 * @param {{ key: string, file: object, mediaType: string, sha256: string, response?: string }} delivered The file.
 * @returns {Promise<object>}
 */
function deliverStep(id, user, { key, file, mediaType, sha256, response }) {
  return step(id, user, {
    action: 'deliver',
    apply: async (r, t) => {
      Object.assign(r, {
        deliveredFileKey: key,
        deliveredFilename: file.originalname.slice(0, 500),
        deliveredMediaType: mediaType,
        deliveredSizeBytes: file.size,
        staffResponse: response ?? r.staffResponse,
        handledById: user.id,
        completedAt: new Date(),
      });
      await notifyRequester(
        r,
        `Your copy for ${r.referenceNumber} is ready`,
        response || 'Download it from your requests.',
        t,
      );
      return { sha256, file: r.deliveredFilename };
    },
  });
}

/**
 * Adds a message to a request. Staff may add internal notes, which members never see. The other party is notified
 * of shared messages.
 *
 * @param {string} id Identifier of the request.
 * @param {{ body: string, internal: boolean }} input The message.
 * @param {object} user The principal.
 * @returns {Promise<object>} The message.
 */
export async function addMessage(id, { body, internal }, user) {
  return sequelize.transaction(async (t) => {
    const r = await getRequestOr404(id, user, { transaction: t });
    const staff = isStaff(user);
    if (internal && !staff) throw forbidden();
    if (!isOpen(r) && !internal) throw conflict('This request is closed. Make a new request instead.');
    const m = await models.RequestMessage.create(
      { requestId: id, authorId: user.id, body, internal: Boolean(internal) },
      { transaction: t },
    );
    await audit(
      { action: 'request.message', resourceType: 'Request', resourceId: id, metadata: { internal: Boolean(internal) } },
      { transaction: t },
    );
    if (!internal) {
      if (r.requesterId === user.id)
        await notifyPermissionHolders(
          ['requests.manage'],
          {
            eventType: 'request.message',
            title: `New message on ${r.referenceNumber} from ${user.fullName}`,
            body: body.slice(0, 500),
            link: `/staff/requests/${id}`,
            entityType: 'Request',
            entityId: id,
          },
          { transaction: t, except: user.id },
        );
      else
        await notifyUsers(
          [r.requesterId],
          {
            eventType: 'request.message',
            title: `New message about ${r.referenceNumber}`,
            body: body.slice(0, 500),
            link: `/my/requests/${id}`,
            entityType: 'Request',
            entityId: id,
          },
          { transaction: t },
        );
    }
    return m;
  });
}

/**
 * Queues the records of an approved visit at the search-room desk for the booked day, so they are fetched and
 * waiting. A record that cannot be produced (closed under the thirty-year rule, say, or the searcher not yet
 * approved) is left out and noted for staff.
 *
 * @param {string} id The approved visit request.
 * @param {object} user Who approved it.
 * @returns {Promise<{ queued: number, skipped: string[] }>}
 */
export async function queueVisitRecords(id, user) {
  const r = await models.Request.findByPk(id, {
    include: [
      {
        model: models.RequestItem,
        as: 'requestItems',
        include: [{ model: models.Item, as: 'item', attributes: ['id', 'title'] }],
      },
    ],
  });
  if (!r || r.type !== 'visit' || r.status !== 'approved') return { queued: 0, skipped: [] };
  const forDate = r.scheduledFor ? new Date(r.scheduledFor).toISOString().slice(0, 10) : undefined;
  const skipped = [];
  let queued = 0;
  for (const ri of r.requestItems) {
    try {
      await requestProduction(r.requesterId, ri.itemId, { forDate, purpose: r.purpose, requestId: r.id }, user);
      queued += 1;
    } catch (err) {
      skipped.push(`${ri.item?.title || ri.itemId}: ${err.message}`);
    }
  }
  if (skipped.length)
    await models.RequestMessage.create({
      requestId: r.id,
      authorId: user.id,
      body: `Not queued at the search-room desk:\n${skipped.join('\n')}`.slice(0, 4000),
      internal: true,
    });
  return { queued, skipped };
}
