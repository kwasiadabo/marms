/**
 * Safeguarding the records: the missing and misplaced register, stocktaking, condition notes, the searcher history
 * and the closing-time alert.
 *
 * The register records every record that cannot be found where it should be, whether found missing in a stocktake,
 * not found when fetched for a searcher, or reported by a member of staff. While a record has an open entry it cannot
 * be asked for. A stocktake checks a record group, class or location against the list of what should be there and,
 * when completed, opens register entries for what is missing or misplaced and notes the condition of what was seen.
 * The searcher history lists who had which record at the desk and when, for investigations; its times can be matched
 * to CCTV footage.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { notifyPermissionHolders, notifyUsers } from '../../services/notification.service.js';
import { getSetting } from '../../services/settings.service.js';
import { missingWorkflow, stocktakeWorkflow } from '../../workflows/safeguarding.workflow.js';
import { productionWorkflow } from '../../workflows/searchroom.workflow.js';
import { compareCodes } from '../units/classList.service.js';
import { containsPattern } from '../../utils/search.js';
import { pageParams } from '../../utils/pagination.js';

const ITEM_ATTRS = ['id', 'title', 'archivalReference', 'referenceCode', 'status', 'shelfId', 'condition'];
const itemInclude = (extra = {}) => ({
  model: models.Item,
  as: 'item',
  attributes: ITEM_ATTRS,
  include: [{ model: models.Shelf, as: 'shelf', attributes: ['id', 'name'] }],
  ...extra,
});
const entryRef = (e) => e.item?.archivalReference || e.item?.referenceCode || '';
const byRef = (a, b) => compareCodes(entryRef(a), entryRef(b));
const refOf = (item) => item.archivalReference || item.referenceCode;

// ---------------------------------------------------------------------------------------------------------------
// Condition notes

/**
 * Notes the condition of a record and makes it the record's current condition.
 *
 * @param {string} itemId The record.
 * @param {{ condition: string, notes?: string, source: string, productionId?: string, stocktakeId?: string }} data
 * @param {object} user Who noted it.
 * @param {{ transaction?: import('sequelize').Transaction }} [opts]
 * @returns {Promise<object>} The note.
 */
export async function recordCondition(itemId, data, user, { transaction } = {}) {
  const note = await models.ConditionNote.create(
    {
      itemId,
      condition: data.condition,
      source: data.source,
      notes: data.notes || null,
      productionId: data.productionId || null,
      stocktakeId: data.stocktakeId || null,
      recordedById: user.id,
    },
    { transaction },
  );
  await models.Item.update({ condition: data.condition }, { where: { id: itemId }, transaction });
  return note;
}

// ---------------------------------------------------------------------------------------------------------------
// Missing and misplaced register

/**
 * The open register entry for a record, if any.
 *
 * @param {string} itemId The record.
 * @param {{ transaction?: import('sequelize').Transaction }} [opts]
 * @returns {Promise<object|null>}
 */
export const openMissing = (itemId, { transaction } = {}) =>
  models.MissingRecord.findOne({ where: { itemId, status: 'open' }, transaction });

/**
 * Opens an entry in the missing and misplaced register and tells the staff who keep it. If the record already has
 * an open entry, that entry is returned instead (a manual report of an open record is refused).
 *
 * @param {object} data Record, kind, details, where it was last seen or found, and what found it (source,
 *   stocktakeId, productionId).
 * @param {object} user Who reports it.
 * @param {{ transaction?: import('sequelize').Transaction }} [opts]
 * @returns {Promise<object>} The entry.
 */
export async function reportMissing(data, user, { transaction } = {}) {
  const run = async (t) => {
    const item = await models.Item.findByPk(data.itemId, { attributes: ITEM_ATTRS, transaction: t });
    if (!item) throw notFound('Record');
    const existing = await openMissing(item.id, { transaction: t });
    if (existing) {
      if ((data.source || 'report') === 'report')
        throw conflict(`This record is already in the register as ${existing.number}`);
      return existing;
    }
    const entry = await models.MissingRecord.create(
      {
        number: await nextReference('MIS', { transaction: t }),
        itemId: item.id,
        kind: data.kind || 'missing',
        status: 'open',
        source: data.source || 'report',
        stocktakeId: data.stocktakeId || null,
        productionId: data.productionId || null,
        details: data.details || null,
        lastSeen: data.lastSeen || null,
        foundAt: data.foundAt || null,
        reportedById: user.id,
        reportedAt: new Date(),
      },
      { transaction: t },
    );
    await audit(
      {
        action: 'missing.reported',
        resourceType: 'MissingRecord',
        resourceId: entry.id,
        after: { itemId: item.id, kind: entry.kind, source: entry.source, number: entry.number },
      },
      { transaction: t },
    );
    await notifyPermissionHolders(
      ['stock.audit'],
      {
        eventType: 'missing.reported',
        title: `${entry.kind === 'missing' ? 'Missing' : 'Misplaced'}: ${refOf(item)} (${entry.number})`,
        body: item.title,
        link: `/staff/missing?open=${entry.id}`,
        entityType: 'MissingRecord',
        entityId: entry.id,
      },
      { transaction: t, except: user.id },
    );
    return entry;
  };
  return transaction ? run(transaction) : sequelize.transaction(run);
}

/**
 * Closes or reopens a register entry: the record was found (or put back in its place), it is written off as lost
 * (Senior Archivist), or the entry is reopened.
 *
 * @param {string} id The entry.
 * @param {'found'|'write_off'|'reopen'} action What happened.
 * @param {{ note: string, foundAt?: string }} details How, and where it was found.
 * @param {object} user Who.
 * @returns {Promise<object>}
 */
export async function resolveMissing(id, action, { note, foundAt }, user) {
  const def = missingWorkflow.transitions[action];
  if (!def) throw badRequest('Unknown action');
  if (!user.permissions.has(def.perm)) throw forbidden();
  if (!note || note.trim().length < 3) throw badRequest('Please say what happened');
  return sequelize.transaction(async (t) => {
    const entry = await models.MissingRecord.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!entry) throw notFound('Register entry');
    const from = entry.status;
    missingWorkflow.assert(from, action);
    if (action === 'reopen' && (await openMissing(entry.itemId, { transaction: t })))
      throw conflict('This record already has an open entry in the register');
    await entry.update(
      action === 'reopen'
        ? { status: 'open', resolvedById: null, resolvedAt: null, resolution: null }
        : {
            status: missingWorkflow.next(from, action),
            resolvedById: user.id,
            resolvedAt: new Date(),
            resolution: note.trim(),
            foundAt: foundAt || entry.foundAt,
          },
      { transaction: t },
    );
    await audit(
      {
        action: `missing.${action}`,
        resourceType: 'MissingRecord',
        resourceId: entry.id,
        before: { status: from },
        after: { status: entry.status },
        reason: note,
      },
      { transaction: t },
    );
    return entry;
  });
}

/**
 * The register, newest first, filtered by status, kind or words in the record's reference or title.
 *
 * @param {{ status?: string, kind?: string, q?: string, itemId?: string, page: number, pageSize: number }} query
 * @returns {Promise<{ rows: object[], count: number }>}
 */
export async function listMissing({ status, kind, q, itemId, page, pageSize }) {
  const where = {};
  if (status) where.status = status;
  if (kind) where.kind = kind;
  if (itemId) where.itemId = itemId;
  const itemWhere = q
    ? {
        [Op.or]: [
          { title: { [Op.like]: containsPattern(q) } },
          { archivalReference: { [Op.like]: containsPattern(q) } },
          { referenceCode: { [Op.like]: containsPattern(q) } },
        ],
      }
    : undefined;
  return models.MissingRecord.findAndCountAll({
    where,
    include: [
      itemInclude({ where: itemWhere, required: Boolean(itemWhere) }),
      { model: models.User, as: 'reportedBy', attributes: ['id', 'fullName'] },
      { model: models.User, as: 'resolvedBy', attributes: ['id', 'fullName'] },
      { model: models.Stocktake, as: 'stocktake', attributes: ['id', 'number', 'title'] },
    ],
    order: [['reportedAt', 'DESC']],
    distinct: true,
    ...pageParams({ page, pageSize }),
  });
}

/**
 * One register entry with its record, the people involved and the stocktake that found it.
 *
 * @param {string} id The entry.
 * @returns {Promise<object>}
 */
export async function getMissing(id) {
  const entry = await models.MissingRecord.findByPk(id, {
    include: [
      itemInclude(),
      { model: models.User, as: 'reportedBy', attributes: ['id', 'fullName'] },
      { model: models.User, as: 'resolvedBy', attributes: ['id', 'fullName'] },
      { model: models.Stocktake, as: 'stocktake', attributes: ['id', 'number', 'title'] },
    ],
  });
  if (!entry) throw notFound('Register entry');
  return entry;
}

/**
 * A record could not be found in the repository when it was fetched for a searcher: the request is cancelled, the
 * searcher is told, and the record is reported missing.
 *
 * @param {string} productionId The production.
 * @param {string} [note] Where staff looked.
 * @param {object} staff The member of staff.
 * @returns {Promise<object>} The register entry.
 */
export async function notFoundAtDesk(productionId, note, staff) {
  return sequelize.transaction(async (t) => {
    const p = await models.Production.findByPk(productionId, {
      include: [{ model: models.Item, as: 'item', attributes: ITEM_ATTRS }],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!p) throw notFound('Production');
    productionWorkflow.assert(p.status, 'not_found', 'Only a record waiting to be fetched can be reported not found');
    await p.update(
      {
        status: productionWorkflow.next(p.status, 'not_found'),
        refusalReason: 'The record could not be found in the repository',
        notes: note || p.notes,
      },
      { transaction: t },
    );
    await audit(
      { action: 'production.not_found', resourceType: 'Production', resourceId: p.id, reason: note || undefined },
      { transaction: t },
    );
    await notifyUsers(
      [p.userId],
      {
        eventType: 'production.decided',
        title: `Not available today: ${refOf(p.item)} ${p.item.title}`.slice(0, 200),
        body: 'The record could not be found in the repository. The archive staff are looking for it.',
        link: '/my',
        entityType: 'Production',
        entityId: p.id,
        email: false,
      },
      { transaction: t },
    );
    return reportMissing(
      {
        itemId: p.itemId,
        kind: 'missing',
        source: 'desk',
        productionId: p.id,
        details: note || 'Not found when fetched for a searcher',
      },
      staff,
      { transaction: t },
    );
  });
}

// ---------------------------------------------------------------------------------------------------------------
// A record's safeguarding summary

/**
 * Everything about a record's safety: its open register entry and past entries, its condition notes, and who has
 * had it in the search room.
 *
 * @param {string} itemId The record.
 * @returns {Promise<object>}
 */
export async function itemSafeguarding(itemId) {
  const item = await models.Item.findByPk(itemId, { attributes: ITEM_ATTRS });
  if (!item) throw notFound('Record');
  const [missing, conditions, seenBy] = await Promise.all([
    models.MissingRecord.findAll({
      where: { itemId },
      include: [{ model: models.User, as: 'reportedBy', attributes: ['id', 'fullName'] }],
      order: [['reportedAt', 'DESC']],
    }),
    models.ConditionNote.findAll({
      where: { itemId },
      include: [{ model: models.User, as: 'recordedBy', attributes: ['id', 'fullName'] }],
      order: [['createdAt', 'DESC']],
      limit: 50,
    }),
    models.Production.findAll({
      where: { itemId, issuedAt: { [Op.ne]: null } },
      include: [{ model: models.User, as: 'user', attributes: ['id', 'fullName'] }],
      order: [['issuedAt', 'DESC']],
      limit: 50,
    }),
  ]);
  return {
    condition: item.condition,
    openMissing: missing.find((m) => m.status === 'open') || null,
    missing,
    conditions,
    seenBy,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Stocktaking

/**
 * Counts a stocktake's entries by result.
 *
 * @param {object[]} entries The entries.
 * @returns {Record<string, number>}
 */
const tally = (entries) =>
  entries.reduce((acc, e) => ({ ...acc, [e.result]: (acc[e.result] || 0) + 1, total: acc.total + 1 }), {
    total: 0,
    pending: 0,
    present: 0,
    missing: 0,
    elsewhere: 0,
    unexpected: 0,
  });

/**
 * Starts a stocktake of one record group, class or location: an entry is made for every record that should be
 * there (records withdrawn from the archive are left out). Records out to a searcher in the search room are marked
 * present at once, with a note of who has them.
 *
 * @param {{ unitId?: string, classId?: string, shelfId?: string, title?: string, notes?: string }} data Scope.
 * @param {object} user Who.
 * @returns {Promise<object>} The stocktake.
 */
export async function startStocktake({ unitId, classId, shelfId, title, notes }, user) {
  const scopes = [unitId, classId, shelfId].filter(Boolean);
  if (scopes.length !== 1) throw badRequest('Choose one record group, class or location to check');
  let label;
  const where = { status: { [Op.ne]: 'withdrawn' } };
  if (classId) {
    const c = await models.RecordClass.findByPk(classId, { include: [{ model: models.Unit, as: 'unit' }] });
    if (!c) throw notFound('Class');
    label = `${c.unit?.code || ''}/${c.code} ${c.title}`.trim();
    where.classId = classId;
  } else if (unitId) {
    const u = await models.Unit.findByPk(unitId);
    if (!u) throw notFound('Record group');
    label = `${u.code} ${u.name}`;
    where.unitId = unitId;
  } else {
    const s = await models.Shelf.findByPk(shelfId);
    if (!s) throw notFound('Location');
    label = s.name;
    where.shelfId = shelfId;
  }
  const open = await models.Stocktake.findOne({
    where: { status: 'in_progress', unitId: unitId || null, classId: classId || null, shelfId: shelfId || null },
  });
  if (open) throw conflict(`A stocktake of this is already in progress: ${open.number}`);
  const items = await models.Item.findAll({ where, attributes: ['id'] });
  if (!items.length) throw conflict('There are no records to check here');
  return sequelize.transaction(async (t) => {
    const st = await models.Stocktake.create(
      {
        number: await nextReference('STK', { transaction: t }),
        title: title?.trim() || `Stocktake of ${label}`,
        unitId: unitId || null,
        classId: classId || null,
        shelfId: shelfId || null,
        status: 'in_progress',
        startedById: user.id,
        startedAt: new Date(),
        notes: notes || null,
      },
      { transaction: t },
    );
    // Records out in the search room are accounted for: they are marked present, with who has them.
    const out = await models.Production.findAll({
      where: { status: 'issued', itemId: items.map((i) => i.id) },
      include: [{ model: models.User, as: 'user', attributes: ['fullName'] }],
      transaction: t,
    });
    const outBy = new Map(out.map((p) => [p.itemId, p]));
    await models.StocktakeEntry.bulkCreate(
      items.map((i) => {
        const p = outBy.get(i.id);
        return p
          ? {
              stocktakeId: st.id,
              itemId: i.id,
              expected: true,
              result: 'present',
              note: `Out in the search room, issued to ${p.user?.fullName} at ${p.issuedAt.toISOString().slice(0, 16).replace('T', ' ')} GMT`,
              checkedById: user.id,
              checkedAt: new Date(),
            }
          : { stocktakeId: st.id, itemId: i.id, expected: true, result: 'pending' };
      }),
      { transaction: t },
    );
    await audit(
      {
        action: 'stocktake.started',
        resourceType: 'Stocktake',
        resourceId: st.id,
        after: { number: st.number, title: st.title, records: items.length },
      },
      { transaction: t },
    );
    return st;
  });
}

/**
 * Stocktakes, newest first, with their counts.
 *
 * @param {{ status?: string }} query
 * @returns {Promise<object[]>}
 */
export async function listStocktakes({ status } = {}) {
  const list = await models.Stocktake.findAll({
    where: status ? { status } : {},
    include: [
      { model: models.User, as: 'startedBy', attributes: ['id', 'fullName'] },
      { model: models.StocktakeEntry, as: 'entries', attributes: ['result'] },
    ],
    order: [['startedAt', 'DESC']],
    limit: 200,
  });
  return list.map((s) => {
    const { entries, ...rest } = s.toJSON();
    return { ...rest, counts: tally(entries) };
  });
}

/**
 * A stocktake with its entries in reference order and its counts.
 *
 * @param {string} id The stocktake.
 * @returns {Promise<object>}
 */
export async function getStocktake(id) {
  const st = await models.Stocktake.findByPk(id, {
    include: [
      { model: models.User, as: 'startedBy', attributes: ['id', 'fullName'] },
      { model: models.User, as: 'completedBy', attributes: ['id', 'fullName'] },
      { model: models.Unit, as: 'unit', attributes: ['id', 'code', 'name'] },
      { model: models.RecordClass, as: 'recordClass', attributes: ['id', 'code', 'title'] },
      { model: models.Shelf, as: 'shelf', attributes: ['id', 'name'] },
      {
        model: models.StocktakeEntry,
        as: 'entries',
        include: [itemInclude(), { model: models.User, as: 'checkedBy', attributes: ['id', 'fullName'] }],
      },
    ],
  });
  if (!st) throw notFound('Stocktake');
  const out = st.toJSON();
  out.entries.sort((a, b) => Number(b.expected) - Number(a.expected) || byRef(a, b));
  out.counts = tally(out.entries);
  return out;
}

/**
 * Loads a stocktake that is still in progress.
 *
 * @param {string} id The stocktake.
 * @param {import('sequelize').Transaction} [transaction]
 * @returns {Promise<object>}
 */
async function inProgress(id, transaction) {
  const st = await models.Stocktake.findByPk(id, { transaction });
  if (!st) throw notFound('Stocktake');
  if (st.status !== 'in_progress') throw conflict('This stocktake is finished');
  return st;
}

/**
 * Records what was found for one record: present, missing or found elsewhere, with its condition and a note.
 *
 * @param {string} stocktakeId The stocktake.
 * @param {string} entryId The entry.
 * @param {{ result: string, condition?: string|null, foundAt?: string, note?: string }} data
 * @param {object} user Who checked it.
 * @returns {Promise<object>}
 */
export async function checkEntry(stocktakeId, entryId, data, user) {
  await inProgress(stocktakeId);
  const e = await models.StocktakeEntry.findOne({ where: { id: entryId, stocktakeId } });
  if (!e) throw notFound('Entry');
  if (!e.expected && data.result !== 'unexpected')
    throw badRequest('A record that belongs elsewhere stays marked as found here');
  if (e.expected && data.result === 'unexpected') throw badRequest('This record belongs here');
  if (data.result === 'elsewhere' && !data.foundAt?.trim()) throw badRequest('Say where it was found');
  await e.update({
    result: data.result,
    condition: data.condition === undefined ? e.condition : data.condition,
    foundAt: data.result === 'elsewhere' || data.result === 'unexpected' ? data.foundAt || e.foundAt : null,
    note: data.note === undefined ? e.note : data.note,
    checkedById: data.result === 'pending' ? null : user.id,
    checkedAt: data.result === 'pending' ? null : new Date(),
  });
  return e;
}

/**
 * Adds a record found during the stocktake that belongs somewhere else, by its reference or id.
 *
 * @param {string} stocktakeId The stocktake.
 * @param {{ itemId?: string, reference?: string, note?: string, condition?: string }} data
 * @param {object} user Who found it.
 * @returns {Promise<object>} The entry.
 */
export async function addUnexpected(stocktakeId, { itemId, reference, note, condition }, user) {
  const st = await inProgress(stocktakeId);
  const item = itemId
    ? await models.Item.findByPk(itemId, { attributes: ITEM_ATTRS })
    : await models.Item.findOne({
        where: {
          [Op.or]: [{ archivalReference: reference?.trim().toUpperCase() }, { referenceCode: reference?.trim() }],
        },
        attributes: ITEM_ATTRS,
      });
  if (!item) throw notFound('Record with that reference');
  const existing = await models.StocktakeEntry.findOne({ where: { stocktakeId: st.id, itemId: item.id } });
  if (existing) {
    if (existing.expected)
      throw conflict(`${refOf(item)} belongs here: mark it present in the list`, { entryId: existing.id });
    throw conflict(`${refOf(item)} is already on this stocktake`);
  }
  return models.StocktakeEntry.create({
    stocktakeId: st.id,
    itemId: item.id,
    expected: false,
    result: 'unexpected',
    condition: condition || null,
    note: note || null,
    foundAt: 'Found during this stocktake',
    checkedById: user.id,
    checkedAt: new Date(),
  });
}

/**
 * Marks every record not yet checked as present, once the checker has gone along the shelves and noted only the
 * exceptions.
 *
 * @param {string} stocktakeId The stocktake.
 * @param {object} user Who.
 * @returns {Promise<number>} How many entries were marked.
 */
export async function markRemainingPresent(stocktakeId, user) {
  await inProgress(stocktakeId);
  const [n] = await models.StocktakeEntry.update(
    { result: 'present', checkedById: user.id, checkedAt: new Date() },
    { where: { stocktakeId, result: 'pending' } },
  );
  return n;
}

/**
 * Completes a stocktake once every record is checked. Records missing go into the register as missing, records found
 * in the wrong place as misplaced (unless already there), and every condition noted becomes a condition note. The
 * staff who keep the register are told the result.
 *
 * @param {string} id The stocktake.
 * @param {object} user Who.
 * @returns {Promise<object>} The stocktake with its counts.
 */
export async function completeStocktake(id, user) {
  const result = await sequelize.transaction(async (t) => {
    const st = await models.Stocktake.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!st) throw notFound('Stocktake');
    stocktakeWorkflow.assert(st.status, 'complete');
    const entries = await models.StocktakeEntry.findAll({
      where: { stocktakeId: id },
      include: [itemInclude()],
      transaction: t,
    });
    const pending = entries.filter((e) => e.result === 'pending').length;
    if (pending) throw conflict(`${pending} record${pending === 1 ? ' has' : 's have'} not been checked yet`);
    let reported = 0;
    for (const e of entries) {
      if (['missing', 'elsewhere', 'unexpected'].includes(e.result)) {
        const before = await openMissing(e.itemId, { transaction: t });
        if (!before) {
          await reportMissing(
            {
              itemId: e.itemId,
              kind: e.result === 'missing' ? 'missing' : 'misplaced',
              source: 'stocktake',
              stocktakeId: st.id,
              details: e.note || `${st.number}: ${st.title}`,
              foundAt: e.result === 'missing' ? null : e.foundAt,
            },
            user,
            { transaction: t },
          );
          reported += 1;
        }
      }
      if (e.condition)
        await recordCondition(
          e.itemId,
          { condition: e.condition, notes: e.note, source: 'stocktake', stocktakeId: st.id },
          user,
          { transaction: t },
        );
    }
    await st.update(
      { status: stocktakeWorkflow.next(st.status, 'complete'), completedById: user.id, completedAt: new Date() },
      { transaction: t },
    );
    const counts = tally(entries);
    await audit(
      {
        action: 'stocktake.completed',
        resourceType: 'Stocktake',
        resourceId: st.id,
        before: { status: 'in_progress' },
        after: { status: 'completed', ...counts, reported },
      },
      { transaction: t },
    );
    await notifyPermissionHolders(
      ['stock.audit'],
      {
        eventType: 'stocktake.completed',
        title: `${st.number} completed: ${counts.present} present, ${counts.missing} missing, ${counts.elsewhere + counts.unexpected} misplaced`,
        body: st.title,
        link: `/staff/stocktakes/${st.id}`,
        entityType: 'Stocktake',
        entityId: st.id,
      },
      { transaction: t, except: user.id },
    );
    return st;
  });
  return getStocktake(result.id);
}

/**
 * Cancels a stocktake in progress, with a reason. Nothing is reported.
 *
 * @param {string} id The stocktake.
 * @param {string} reason Why.
 * @param {object} user Who.
 * @returns {Promise<object>}
 */
export async function cancelStocktake(id, reason, user) {
  if (!reason || reason.trim().length < 3) throw badRequest('Please give a reason');
  const st = await models.Stocktake.findByPk(id);
  if (!st) throw notFound('Stocktake');
  stocktakeWorkflow.assert(st.status, 'cancel');
  await st.update({
    status: stocktakeWorkflow.next(st.status, 'cancel'),
    completedById: user.id,
    completedAt: new Date(),
    notes: [st.notes, `Cancelled: ${reason.trim()}`].filter(Boolean).join('\n'),
  });
  await audit({
    action: 'stocktake.cancelled',
    resourceType: 'Stocktake',
    resourceId: st.id,
    before: { status: 'in_progress' },
    after: { status: 'cancelled' },
    reason,
  });
  return st;
}

// ---------------------------------------------------------------------------------------------------------------
// Searcher history

/**
 * Every record issued at the desk, newest first: who had it, from when to when, the seat, who issued and received it
 * and its condition each way. Filtered by searcher, record and dates.
 *
 * @param {{ userId?: string, itemId?: string, from?: string, to?: string, q?: string, page?: number,
 *   pageSize?: number, all?: boolean }} query `all` returns every match (for export).
 * @returns {Promise<{ rows: object[], count: number }>}
 */
export async function history({ userId, itemId, from, to, q, page = 1, pageSize = 50, all = false }) {
  const where = { issuedAt: { [Op.ne]: null } };
  if (userId) where.userId = userId;
  if (itemId) where.itemId = itemId;
  if (from || to)
    where.issuedAt = {
      [Op.ne]: null,
      ...(from ? { [Op.gte]: new Date(`${from}T00:00:00Z`) } : {}),
      ...(to ? { [Op.lt]: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400_000) } : {}),
    };
  if (q) {
    const like = { [Op.like]: containsPattern(q) };
    where[Op.or] = [{ '$user.fullName$': like }, { '$item.title$': like }, { '$item.archivalReference$': like }];
  }
  return models.Production.findAndCountAll({
    where,
    include: [
      { model: models.User, as: 'user', attributes: ['id', 'fullName'] },
      { model: models.Item, as: 'item', attributes: ['id', 'title', 'archivalReference', 'referenceCode'] },
      { model: models.SearchRoomVisit, as: 'visit', attributes: ['id', 'seat', 'signedInAt', 'signedOutAt'] },
      { model: models.User, as: 'issuedBy', attributes: ['id', 'fullName'] },
      { model: models.User, as: 'returnedBy', attributes: ['id', 'fullName'] },
    ],
    order: [['issuedAt', 'DESC']],
    subQuery: false,
    ...(all ? { limit: 50_000 } : pageParams({ page, pageSize })),
  });
}

/**
 * The searcher history as CSV (UTF-8 with a byte-order mark, so spreadsheet programs read the cedi sign and Twi
 * letters correctly).
 *
 * @param {object[]} rows Productions from `history`.
 * @returns {string}
 */
export function historyCsv(rows) {
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
  };
  const iso = (d) => (d ? new Date(d).toISOString().replace('T', ' ').slice(0, 16) : '');
  const head = [
    'Issued (GMT)',
    'Returned (GMT)',
    'Searcher',
    'Reference',
    'Title',
    'Seat',
    'Issued by',
    'Condition out',
    'Received by',
    'Condition in',
    'Notes',
  ];
  const lines = rows.map((p) =>
    [
      iso(p.issuedAt),
      iso(p.returnedAt),
      p.user?.fullName,
      p.item ? refOf(p.item) : '',
      p.item?.title,
      p.visit?.seat,
      p.issuedBy?.fullName,
      p.conditionOut,
      p.returnedBy?.fullName,
      p.conditionIn,
      p.notes,
    ]
      .map(cell)
      .join(','),
  );
  return `\uFEFF${[head.join(','), ...lines].join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------------------------------------------
// Closing-time alert

/**
 * After closing time, tells the desk staff and the Archivist once a day which records are still out, including any
 * not returned from earlier days. Run every few minutes by the server.
 *
 * @param {Date} [now] The time (for tests).
 * @returns {Promise<{ alerted: boolean, out: number, overdue: number }>}
 */
export async function closingTimeAlert(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const time = now.toISOString().slice(11, 16);
  const closing = String(await getSetting('searchRoom.closingTime'));
  if (time < closing) return { alerted: false, out: 0, overdue: 0 };
  const out = await models.Production.findAll({ where: { status: 'issued' }, attributes: ['id', 'issuedAt'] });
  if (!out.length) return { alerted: false, out: 0, overdue: 0 };
  const startOfDay = new Date(`${day}T00:00:00Z`);
  const already = await models.Notification.findOne({
    where: { eventType: 'searchroom.still_out', createdAt: { [Op.gte]: startOfDay } },
  });
  const overdue = out.filter((p) => p.issuedAt < startOfDay).length;
  if (already) return { alerted: false, out: out.length, overdue };
  await notifyPermissionHolders(['searchroom.desk', 'stock.audit'], {
    eventType: 'searchroom.still_out',
    title: `${out.length} record${out.length === 1 ? ' is' : 's are'} still out after closing time${overdue ? `, ${overdue} from earlier days` : ''}`,
    body: 'Collect them and check them back in at the desk.',
    link: '/staff/searchroom',
    email: true,
  });
  await audit({ action: 'searchroom.still_out', resourceType: 'Production', after: { out: out.length, overdue } });
  return { alerted: true, out: out.length, overdue };
}
