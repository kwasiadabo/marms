/**
 * Library items and their archiving workflow.
 *
 * The workflow is deliberately short:
 *
 *   registered ─▶ cataloguing ─▶ (digitisation) ─▶ awaiting approval ─▶ published ─▶ withdrawn
 *
 * - An item is registered with its basic details and moves to cataloguing the first time its description is saved.
 * - From cataloguing it is either sent to the Digitisation Officers to be scanned, or sent straight for approval.
 * - When digitisation is finished it goes for approval if the catalogue is complete, otherwise back to cataloguing.
 * - The Senior Archivist approves it (it then appears on the public portal) or returns it with a note. By default the
 *   person who sent an item for approval cannot approve it themselves.
 * - A published item can be withdrawn from the portal with a reason, and later reopened for cataloguing.
 *
 * Every step is recorded in the item's history (ItemEvent) and in the audit trail, and the people who need to act
 * next are notified. Concurrent edits are detected with a version number, so nobody silently overwrites another
 * person's changes.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { env } from '../../config/env.js';
import { audit, diff } from '../../services/audit.service.js';
import { getSetting } from '../../services/settings.service.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { notifyPermissionHolders, notifyRoleHolders, notifyUsers } from '../../services/notification.service.js';
import { badRequest, conflict, forbidden, notFound, validationError } from '../../utils/errors.js';
import { containsPattern, searchWords } from '../../utils/search.js';
import { openEntryFor } from '../digitisation/digitisation.service.js';
import { assertUnitUsable, unitInclude } from '../units/units.service.js';
import { itemWorkflow } from '../../workflows/item.workflow.js';
import { closedUntilFor, defaultAccessLevel, normaliseReference } from './access.js';

// Fields that must be filled in before an item can be approved for the public portal.
// Fields that must be filled in before a record can be released into the finding aids.
export const REQUIRED_FOR_APPROVAL = [
  ['title', 'Title'],
  ['itemType', 'Kind of record'],
  ['unitId', 'Record group'],
  ['archivalReference', 'Archival reference'],
  ['dates', 'Date or year'],
  ['shelfId', 'Location'],
];

/**
 * Lists the required catalogue fields that are still empty.
 *
 * @param {object} item The item.
 * @returns {Array<{ field: string, label: string }>}
 */
export function missingFields(item) {
  return REQUIRED_FOR_APPROVAL.filter(([field]) =>
    field === 'dates' ? !item.dateExpression && !item.yearStart : !String(item[field] ?? '').trim(),
  ).map(([field, label]) => ({ field, label }));
}

// Statuses in which scans can be added, removed or reordered.
export const FILE_EDIT_STATUSES = ['registered', 'cataloguing', 'digitisation'];

const userAttrs = ['id', 'fullName'];
const shelfInclude = { model: models.Shelf, as: 'shelf', attributes: ['id', 'name', 'area', 'active'] };
const classInclude = { model: models.RecordClass, as: 'recordClass', attributes: ['id', 'code', 'title', 'active'] };
const detailInclude = [
  shelfInclude,
  unitInclude,
  classInclude,
  { model: models.User, as: 'registeredBy', attributes: userAttrs },
  { model: models.User, as: 'cataloguedBy', attributes: userAttrs },
  { model: models.User, as: 'submittedBy', attributes: userAttrs },
  { model: models.User, as: 'approvedBy', attributes: userAttrs },
  { model: models.User, as: 'withdrawnBy', attributes: userAttrs },
  { model: models.Accession, as: 'accession', attributes: ['id', 'number', 'title', 'status'] },
  { model: models.Recording, as: 'recording', attributes: ['id', 'status'] },
];

/**
 * Tells whether a user may edit an item's catalogue description in its current status. Before approval anyone who
 * catalogues may edit; while awaiting approval or once published only an approver may (to make corrections).
 *
 * @param {object} item The item.
 * @param {object} user The principal.
 * @returns {boolean}
 */
export function canEdit(item, user) {
  if (['registered', 'cataloguing', 'digitisation'].includes(item.status))
    return user.permissions.has('items.catalogue');
  if (['awaiting_approval', 'published'].includes(item.status)) return user.permissions.has('items.approve');
  return false;
}

/**
 * Lists the workflow actions a user can take on an item now.
 *
 * @param {object} item The item.
 * @param {object} user The principal.
 * @returns {string[]}
 */
export function availableActions(item, user) {
  return itemWorkflow.actions(item.status, (def) => user.permissions.has(def.perm));
}

/**
 * Loads an item or fails with 404.
 *
 * @param {string} id Identifier of the item.
 * @param {object} [options] Extra Sequelize options, such as a transaction and lock.
 * @returns {Promise<object>}
 */
export async function getItemOr404(id, options = {}) {
  const item = await models.Item.findByPk(id, options);
  if (!item) throw notFound('Item');
  return item;
}

/**
 * Records a step in an item's history.
 *
 * @param {object} item The item.
 * @param {string} action What happened, for example "approved".
 * @param {object} [extra] fromStatus, toStatus, note and details.
 * @param {import('sequelize').Transaction} [transaction]
 * @param {string} [userId] Who did it.
 * @returns {Promise<object>}
 */
async function recordEvent(item, action, extra, transaction, userId) {
  return models.ItemEvent.create({ itemId: item.id, action, userId, ...extra }, { transaction });
}

/**
 * Returns an item with everything the staff item page shows: who did each step, its scans in order, its history,
 * the missing required fields, and the actions the user may take.
 *
 * @param {string} id Identifier of the item.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function getItemDetail(id, user) {
  const item = await models.Item.findByPk(id, { include: detailInclude });
  if (!item) throw notFound('Item');
  const [files, events, requests] = await Promise.all([
    models.ItemFile.findAll({
      where: { itemId: id, deletedAt: null },
      attributes: { exclude: ['storageKey', 'accessKey', 'thumbnailKey', 'ocrText'] },
      include: [
        { model: models.User, as: 'uploadedBy', attributes: userAttrs },
        { model: models.User, as: 'ocrCheckedBy', attributes: userAttrs },
      ],
      order: [
        ['sequence', 'ASC'],
        ['createdAt', 'ASC'],
      ],
    }),
    models.ItemEvent.findAll({
      where: { itemId: id },
      include: [{ model: models.User, as: 'user', attributes: userAttrs }],
      order: [['createdAt', 'DESC']],
      limit: 200,
    }),
    models.RequestItem.count({ where: { itemId: id } }),
  ]);
  const batchEntry = await openEntryFor(id);
  return {
    ...item.toJSON(),
    files,
    events,
    requestCount: requests,
    missing: missingFields(item),
    canEdit: canEdit(item, user),
    canEditFiles: FILE_EDIT_STATUSES.includes(item.status) && user.permissions.has('files.upload'),
    availableActions: batchEntry
      ? availableActions(item, user).filter((a) => !itemWorkflow.transitions[a].batchLocked)
      : availableActions(item, user),
    digitisationBatch: batchEntry
      ? {
          id: batchEntry.batch.id,
          batchNumber: batchEntry.batch.batchNumber,
          status: batchEntry.batch.status,
          entryStatus: batchEntry.status,
        }
      : null,
  };
}

/**
 * Searches items for staff, with filters and counts per status for the tabs of the items list.
 *
 * Words are matched separately in the reference code, title, creator, publisher, call number, shelf name and
 * unit name.
 *
 * @param {object} query Validated query: q, status, itemType, accessLevel, needsDigitisation, accessionId (records
 *   made from that accession or added to by one of its lines), page, pageSize, sort, order.
 * @returns {Promise<{ rows: object[], count: number, statusCounts: Record<string, number> }>}
 */
export async function listItems(query) {
  const base = {};
  for (const w of searchWords(query.q)) {
    const like = { [Op.like]: containsPattern(w) };
    (base[Op.and] ??= []).push({
      [Op.or]: [
        { referenceCode: like },
        { title: like },
        { creator: like },
        { publisher: like },
        { callNumber: like },
        { '$shelf.name$': like },
        { '$unit.name$': like },
        { archivalReference: like },
        { identifier: like },
        { plaintiff: like },
        { defendant: like },
      ],
    });
  }
  if (query.itemType) base.itemType = query.itemType;
  if (query.shelfId) base.shelfId = query.shelfId;
  if (query.unitId) base.unitId = query.unitId;
  if (query.classId) base.classId = query.classId;
  if (query.accessLevel) base.accessLevel = query.accessLevel;
  if (query.needsDigitisation !== undefined) base.needsDigitisation = query.needsDigitisation;
  if (query.accessionId) {
    const lines = await models.AccessionItem.findAll({
      where: { accessionId: query.accessionId, itemId: { [Op.ne]: null } },
      attributes: ['itemId'],
    });
    (base[Op.and] ??= []).push({
      [Op.or]: [{ accessionId: query.accessionId }, { id: [...new Set(lines.map((l) => l.itemId))] }],
    });
  }
  const where = query.status ? { ...base, status: query.status } : base;
  const sortable = ['referenceCode', 'archivalReference', 'title', 'status', 'yearStart', 'createdAt', 'updatedAt'];
  const [result, counts] = await Promise.all([
    models.Item.findAndCountAll({
      where,
      attributes: [
        'id',
        'referenceCode',
        'title',
        'itemType',
        'creator',
        'dateExpression',
        'yearStart',
        'status',
        'accessLevel',
        'shelfId',
        'unitId',
        'classId',
        'archivalReference',
        'volumes',
        'closedUntil',
        'needsDigitisation',
        'updatedAt',
        'createdAt',
      ],
      include: [shelfInclude, unitInclude, classInclude],
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
      order: [[sortable.includes(query.sort) ? query.sort : 'updatedAt', query.order === 'asc' ? 'ASC' : 'DESC']],
    }),
    models.Item.findAll({
      where: base,
      include: [
        { ...shelfInclude, attributes: [] },
        { ...unitInclude, attributes: [] },
      ],
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('Item.id')), 'n']],
      group: ['Item.status'],
      raw: true,
    }),
  ]);
  const ids = result.rows.map((r) => r.id);
  const fileCounts = ids.length
    ? await models.ItemFile.findAll({
        where: { itemId: ids, deletedAt: null },
        attributes: ['itemId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
        group: ['itemId'],
        raw: true,
      })
    : [];
  const filesByItem = Object.fromEntries(fileCounts.map((f) => [f.itemId, Number(f.n)]));
  return {
    rows: result.rows.map((r) => ({ ...r.toJSON(), fileCount: filesByItem[r.id] ?? 0 })),
    count: result.count,
    statusCounts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
  };
}

/**
 * Checks that a shelf chosen for an item exists and has not been retired. An item already on a retired shelf may
 * keep it; this check runs only when the shelf is being set or changed.
 *
 * @param {string|null|undefined} shelfId The chosen shelf, or nothing.
 * @param {import('sequelize').Transaction} [transaction]
 * @returns {Promise<void>}
 * @throws {AppError} 422 on the shelfId field when the shelf does not exist or is retired.
 */
async function assertShelfUsable(shelfId, transaction) {
  if (!shelfId) return;
  const shelf = await models.Shelf.findByPk(shelfId, { transaction });
  if (!shelf) throw validationError([{ path: 'shelfId', message: 'Choose a location from the list' }]);
  if (!shelf.active)
    throw validationError([{ path: 'shelfId', message: `${shelf.name} has been retired. Choose another location.` }]);
}

/**
 * Fills in what the thirty-year rule implies: a record whose access was not chosen is closed while it is under thirty
 * years old, and a closed record without an opening date opens thirty years after its last date. The archival
 * reference is written in its standard form.
 *
 * @param {object} data Record fields.
 * @returns {object} The fields with the defaults applied.
 */
function withArchivalDefaults(data) {
  const out = { ...data };
  if ('archivalReference' in out) out.archivalReference = normaliseReference(out.archivalReference);
  if (!out.accessLevel) out.accessLevel = defaultAccessLevel(out);
  if (out.accessLevel === 'closed' && !out.closedUntil) out.closedUntil = closedUntilFor(out);
  return out;
}

/**
 * Checks where a record is placed in the arrangement: its class must belong to its record group, and no other record
 * may have the same archival reference.
 *
 * @param {{ unitId?: string|null, classId?: string|null, archivalReference?: string|null }} data The placement.
 * @param {{ exceptId?: string, transaction?: import('sequelize').Transaction }} [options]
 * @returns {Promise<void>}
 * @throws {AppError} 422 on the classId or archivalReference field.
 */
async function assertPlacement(data, { exceptId, transaction } = {}) {
  if (data.classId) {
    const cls = await models.RecordClass.findByPk(data.classId, { transaction });
    if (!cls) throw validationError([{ path: 'classId', message: 'Choose a class from the list' }]);
    if (data.unitId && cls.unitId !== data.unitId)
      throw validationError([{ path: 'classId', message: 'This class belongs to another record group' }]);
    if (!cls.active)
      throw validationError([{ path: 'classId', message: `Class ${cls.code} has been retired. Choose another.` }]);
  }
  if (data.archivalReference) {
    const clash = await models.Item.findOne({
      where: { archivalReference: data.archivalReference, ...(exceptId && { id: { [Op.ne]: exceptId } }) },
      attributes: ['id', 'referenceCode'],
      transaction,
    });
    if (clash)
      throw validationError([
        {
          path: 'archivalReference',
          message: `${data.archivalReference} is already the reference of ${clash.referenceCode}`,
        },
      ]);
  }
}

/**
 * Registers a newly arrived item. It receives the next reference code, such as MA/2026/0007.
 *
 * @param {object} input Validated registration details.
 * @param {object} user The principal.
 * @param {{ transaction?: import('sequelize').Transaction, event?: object }} [options] Work in the caller's
 *   transaction (registering the records of an accession is all or nothing), and details for the history entry.
 * @returns {Promise<object>} The new item.
 */
export async function registerItem(input, user, { transaction, event } = {}) {
  const data = withArchivalDefaults(input);
  await assertShelfUsable(data.shelfId, transaction);
  await assertUnitUsable(data.unitId, { required: true, transaction });
  await assertPlacement(data, { transaction });
  const prefix = String((await getSetting('institution.referencePrefix')) || 'MA')
    .replace(/[^A-Za-z0-9-]/g, '')
    .slice(0, 12);
  const run = async (t) => {
    const referenceCode = await nextReference(prefix || 'MA', { transaction: t });
    const item = await models.Item.create(
      { ...data, referenceCode, status: 'registered', registeredById: user.id },
      { transaction: t },
    );
    await recordEvent(item, 'registered', { toStatus: 'registered', ...event }, t, user.id);
    await audit(
      { action: 'item.register', resourceType: 'Item', resourceId: item.id, after: { referenceCode, ...data } },
      { transaction: t },
    );
    return item;
  };
  return transaction ? run(transaction) : sequelize.transaction(run);
}

/**
 * Saves changes to an item's catalogue description.
 *
 * The first save of a registered item moves it to cataloguing. Corrections to a published item are recorded as such
 * in its history. The change is refused when someone else has saved the item since it was opened.
 *
 * @param {string} id Identifier of the item.
 * @param {object} data Validated changes, including the version the editor started from.
 * @param {object} user The principal.
 * @returns {Promise<object>} The updated item.
 * @throws {AppError} 403 when the user may not edit the item now, 409 when it changed in the meantime.
 */
export async function updateItem(id, { version, ...changes }, user) {
  return sequelize.transaction(async (t) => {
    const item = await getItemOr404(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!canEdit(item, user))
      throw forbidden(
        item.status === 'withdrawn'
          ? 'Reopen this record before changing it'
          : 'You cannot change this record at its current stage',
      );
    if (item.version !== version)
      throw conflict('Someone else has saved this record since you opened it. Reload it to see their changes.');
    if (changes.shelfId !== undefined && changes.shelfId !== item.shelfId) await assertShelfUsable(changes.shelfId, t);
    if (changes.unitId !== undefined && changes.unitId !== item.unitId)
      await assertUnitUsable(changes.unitId, { required: true, transaction: t });
    if ('archivalReference' in changes) changes.archivalReference = normaliseReference(changes.archivalReference);
    if (
      changes.classId !== undefined ||
      changes.unitId !== undefined ||
      (changes.archivalReference !== undefined && changes.archivalReference !== item.archivalReference)
    )
      await assertPlacement(
        {
          unitId: changes.unitId !== undefined ? changes.unitId : item.unitId,
          classId: changes.classId !== undefined ? changes.classId : item.classId,
          archivalReference: changes.archivalReference !== undefined ? changes.archivalReference : null,
        },
        { exceptId: item.id, transaction: t },
      );
    const next = { ...item.toJSON(), ...changes };
    if (next.accessLevel === 'closed' && !next.closedUntil) changes.closedUntil = closedUntilFor(next);
    const before = item.toJSON();
    const fromStatus = item.status;
    if (item.status === 'registered') item.status = itemWorkflow.next(item.status, 'start_cataloguing');
    item.set({ ...changes, cataloguedById: user.id });
    const changed = diff(before, item.toJSON());
    await item.save({ transaction: t });
    const changedFields = Object.keys(changed.after || {}).filter(
      (k) => !['cataloguedById', 'status', 'updatedAt', 'version'].includes(k),
    );
    if (fromStatus === 'registered')
      await recordEvent(item, 'cataloguing_started', { fromStatus, toStatus: 'cataloguing' }, t, user.id);
    if (changedFields.length)
      await recordEvent(
        item,
        fromStatus === 'published' ? 'published_item_corrected' : 'catalogue_updated',
        { details: { fields: changedFields } },
        t,
        user.id,
      );
    await audit({ action: 'item.update', resourceType: 'Item', resourceId: item.id, ...changed }, { transaction: t });
    return item;
  });
}

/**
 * Checks the item's scans before it goes for approval or is approved: none may still be processing, and every scan
 * must have been processed successfully and passed the malware scan (or been skipped only where scanning is switched
 * off).
 *
 * @param {object[]} files The item's scans.
 * @param {boolean} strict Whether failed and quarantined scans also block the action (approval), not only scans
 *   still processing.
 * @throws {AppError} 400 describing the problem.
 */
function assertFilesSettled(files, strict) {
  if (files.some((f) => f.status === 'processing'))
    throw badRequest('Some scans are still being processed. Wait until they are ready.');
  if (!strict) return;
  const rejected = files.filter((f) => f.qaStatus === 'failed').length;
  if (rejected)
    throw badRequest(
      `${rejected} scan${rejected === 1 ? '' : 's'} failed digitisation quality review. Replace or remove ${rejected === 1 ? 'it' : 'them'} first.`,
    );
  const bad = files.filter(
    (f) =>
      f.status !== 'ready' || !(f.malwareStatus === 'clean' || (f.malwareStatus === 'skipped' && !env.CLAMAV_ENABLED)),
  );
  if (bad.length)
    throw badRequest(
      `${bad.length} scan${bad.length === 1 ? ' has' : 's have'} failed processing or the malware scan. Re-process or remove ${bad.length === 1 ? 'it' : 'them'} first.`,
    );
}

/**
 * Takes a workflow action on an item.
 *
 * @param {string} id Identifier of the item.
 * @param {{ action: string, note?: string }} input The action and an optional note (required for returning,
 *   withdrawing and discarding).
 * @param {object} user The principal.
 * @returns {Promise<object>} The updated item.
 * @throws {AppError} 403 without the permission or when approving one's own submission, 409 when the action does not
 *   apply at the current stage, 400 when required information or scans are missing.
 */
export async function transitionItem(id, { action, note }, user) {
  const def = itemWorkflow.transitions[action];
  return sequelize.transaction(async (t) => {
    const it = await getItemOr404(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!user.permissions.has(def.perm)) throw forbidden();
    itemWorkflow.assert(
      it.status,
      action,
      `This record cannot be ${actionLabel(action)} while it is ${statusLabel(it.status)}`,
    );
    if (def.noteRequired && (!note || note.length < 3)) throw badRequest('Please give a reason');
    if (def.batchLocked) {
      const entry = await openEntryFor(it.id, { transaction: t });
      if (entry)
        throw conflict(
          `This record is in digitisation batch ${entry.batch.batchNumber}. It moves on when the batch is completed.`,
        );
    }
    const files = await models.ItemFile.findAll({ where: { itemId: it.id, deletedAt: null }, transaction: t });
    const missing = missingFields(it);

    if (action === 'submit_for_approval' || action === 'approve') {
      if (missing.length)
        throw badRequest(`Complete the description first: ${missing.map((m) => m.label).join(', ')}`, { missing });
      assertFilesSettled(files, action === 'approve');
    }
    if (action === 'finish_digitisation') {
      if (!files.some((f) => f.status === 'ready')) throw badRequest('Upload at least one scan before finishing');
      assertFilesSettled(files, false);
    }
    if (action === 'approve' && (await getSetting('workflow.separateApprover')) && it.submittedById === user.id)
      throw forbidden('Another person must approve a record you sent for approval');

    const fromStatus = it.status;
    const toStatus = itemWorkflow.next(fromStatus, action, { missing });
    const now = new Date();
    it.status = toStatus;
    if (action === 'send_to_digitisation') it.needsDigitisation = true;
    if (toStatus === 'awaiting_approval')
      Object.assign(it, { submittedById: user.id, submittedAt: now, returnNote: null });
    if (action === 'return') it.returnNote = note;
    if (action === 'approve') Object.assign(it, { approvedById: user.id, publishedAt: now, withdrawalReason: null });
    if (action === 'withdraw' || action === 'discard')
      Object.assign(it, { withdrawnById: user.id, withdrawnAt: now, withdrawalReason: note });
    if (action === 'reopen') Object.assign(it, { withdrawnById: null, withdrawnAt: null });
    await it.save({ transaction: t });

    const eventNote =
      action === 'finish_digitisation' && toStatus === 'cataloguing'
        ? `Catalogue incomplete (${missing.map((m) => m.label).join(', ')}), so the record went back to cataloguing.`
        : note;
    await recordEvent(it, action, { fromStatus, toStatus, note: eventNote }, t, user.id);
    await audit(
      {
        action: `item.${action}`,
        resourceType: 'Item',
        resourceId: it.id,
        before: { status: fromStatus },
        after: { status: toStatus },
        reason: note,
      },
      { transaction: t },
    );
    await notifyFor(action, it, { toStatus }, user, t);
    return it;
  });
}

/**
 * Tells the people who act next about a workflow step.
 *
 * @param {string} action The action taken.
 * @param {object} item The item after the action.
 * @param {{ toStatus: string }} change The resulting status.
 * @param {object} user Who took the action (not notified).
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<void>}
 */
async function notifyFor(action, item, { toStatus }, user, transaction) {
  const base = { entityType: 'Item', entityId: item.id, link: `/staff/items/${item.id}` };
  const name = `${item.referenceCode} ${item.title}`.slice(0, 200);
  const opts = { transaction, except: user.id };
  if (action === 'send_to_digitisation')
    await notifyRoleHolders(
      ['digitisation_officer'],
      {
        ...base,
        eventType: 'item.sent_to_digitisation',
        title: `To scan: ${name}`,
        body: 'A record has been sent for digitisation.',
      },
      opts,
    );
  if (toStatus === 'awaiting_approval')
    await notifyPermissionHolders(
      ['items.approve'],
      {
        ...base,
        eventType: 'item.awaiting_approval',
        title: `Awaiting approval: ${name}`,
        body: 'A record is ready for approval.',
      },
      opts,
    );
  if (action === 'finish_digitisation')
    await notifyUsers(
      [item.cataloguedById || item.registeredById].filter((id) => id !== user.id),
      {
        ...base,
        eventType: 'item.digitisation_completed',
        title: `Scanned: ${name}`,
        body:
          toStatus === 'cataloguing'
            ? 'Digitisation is finished. The description is incomplete, so the record is back with you.'
            : 'Digitisation is finished and the record has gone for approval.',
      },
      { transaction },
    );
  if (action === 'return')
    await notifyUsers(
      [item.submittedById, item.cataloguedById].filter((id) => id && id !== user.id),
      { ...base, eventType: 'item.returned', title: `Returned for changes: ${name}`, body: item.returnNote },
      { transaction },
    );
  if (action === 'approve')
    await notifyUsers(
      [item.submittedById, item.cataloguedById].filter((id) => id && id !== user.id),
      {
        ...base,
        eventType: 'item.approved',
        title: `Published: ${name}`,
        body: 'The record is now on the public portal.',
      },
      { transaction },
    );
}

const ACTION_LABELS = {
  send_to_digitisation: 'sent for digitisation',
  cancel_digitisation: 'taken out of digitisation',
  finish_digitisation: 'marked as digitised',
  submit_for_approval: 'sent for approval',
  approve: 'approved',
  return: 'returned',
  withdraw: 'withdrawn',
  discard: 'discarded',
  reopen: 'reopened',
};
const STATUS_LABELS = {
  registered: 'registered',
  cataloguing: 'being catalogued',
  digitisation: 'being digitised',
  awaiting_approval: 'awaiting approval',
  published: 'published',
  withdrawn: 'withdrawn',
};

/**
 * Describes an action in words for messages.
 *
 * @param {string} a Action name.
 * @returns {string}
 */
const actionLabel = (a) => ACTION_LABELS[a] ?? a;

/**
 * Describes a status in words for messages.
 *
 * @param {string} s Status code.
 * @returns {string}
 */
const statusLabel = (s) => STATUS_LABELS[s] ?? s;
