/**
 * Business rules for digitisation projects, batches, capture and quality review (ported from UG-ARMS).
 *
 * A project must be approved, by someone other than the person who proposed it (while the "separate approver"
 * setting is on), before any batch is planned in it. Each batch moves from planning through capture and processing
 * to quality review. Quality review is done by someone other than the capture operator, and every entry must pass
 * (or be skipped) before the batch can be approved. Failed captures are never overwritten: replacement scans are
 * uploaded as new files.
 *
 * Batches drive the items in them. Starting capture moves each item to the Digitisation stage. Completing the batch
 * finishes digitisation for each captured item, which then goes for approval (or back to cataloguing when its
 * description is incomplete); skipped items, and every item of a failed batch, go back to cataloguing. While an item
 * is in an open batch its own digitisation and approval buttons are locked (see `openEntryFor`).
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { OPEN_BATCH_STATUSES } from '../../database/models/digitisation.js';
import { badRequest, conflict, forbidden, notFound, validationError } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { getSetting } from '../../services/settings.service.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { notifyPermissionHolders, notifyUsers } from '../../services/notification.service.js';
import { assertUnitUsable } from '../units/units.service.js';
import { itemWorkflow } from '../../workflows/item.workflow.js';
import { scanQaWorkflow } from '../../workflows/scan.workflow.js';
import {
  projectWorkflow,
  PROJECT_ACTION_FOR_STATUS,
  batchWorkflow,
  entryWorkflow,
  REVIEW_ACTION,
} from '../../workflows/digitisation.workflow.js';

export { BATCH_ACTION_NAMES } from '../../workflows/digitisation.workflow.js';

// Item stages from which an item can join a batch: before approval, while its scans can still change.
const ITEM_STAGES_FOR_BATCH = ['registered', 'cataloguing', 'digitisation'];
// Batch statuses in which entries can still be added or removed.
const BATCH_EDITABLE = ['planned', 'in_progress', 'rework_required'];
// Statuses of scans that count as captured.
const USABLE_FILE = { [Op.notIn]: ['failed', 'quarantined'] };

const has = (user, perm) => user.permissions.has(perm) || user.permissions.has('digitisation.manage');
const batchLink = (b) => `/staff/digitisation/batches/${b.id}`;
const itemName = (i) => `${i.referenceCode} ${i.title}`.slice(0, 200);

/**
 * Finds the open batch entry for an item, if the item is in a batch that is still being worked on.
 *
 * @param {string} itemId The library item.
 * @param {{ transaction?: import('sequelize').Transaction, exceptBatchId?: string }} [opts]
 * @returns {Promise<object|null>} The entry, with its batch.
 */
export async function openEntryFor(itemId, { transaction, exceptBatchId } = {}) {
  return models.DigitisationItem.findOne({
    where: { itemId },
    include: [
      {
        model: models.DigitisationBatch,
        as: 'batch',
        attributes: ['id', 'batchNumber', 'status', 'ocrEnabled', 'ocrLanguage'],
        where: { status: OPEN_BATCH_STATUSES, ...(exceptBatchId && { id: { [Op.ne]: exceptBatchId } }) },
      },
    ],
    transaction,
  });
}

/**
 * Returns the OCR settings for a scan of an item: those of the item's open batch, or the defaults.
 *
 * @param {string} itemId The library item.
 * @returns {Promise<{ enabled: boolean, language: string|null }>}
 */
export async function ocrSettingsFor(itemId) {
  const entry = await openEntryFor(itemId);
  if (!entry) return { enabled: true, language: null };
  return { enabled: entry.batch.ocrEnabled, language: entry.batch.ocrLanguage || null };
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Projects                                                                                                      */
/* ------------------------------------------------------------------------------------------------------------ */

/**
 * Proposes a digitisation project with a new project code (DP/2026/0001), and tells those who approve projects.
 *
 * @param {object} data Validated project details.
 * @param {object} user The principal; recorded as the proposer.
 * @returns {Promise<object>} The new project.
 * @throws {AppError} 404 when the quality profile does not exist.
 */
export async function createProject(data, user) {
  return sequelize.transaction(async (t) => {
    await assertUnitUsable(data.unitId, { required: true, transaction: t });
    if (data.qualityProfileId && !(await models.QualityProfile.findByPk(data.qualityProfileId, { transaction: t })))
      throw notFound('Capture standard');
    const p = await models.DigitisationProject.create(
      { ...data, code: await nextReference('DP', { transaction: t }), status: 'proposed', createdById: user.id },
      { transaction: t },
    );
    await audit(
      {
        action: 'digitisation.project_created',
        resourceType: 'DigitisationProject',
        resourceId: p.id,
        after: { code: p.code, title: p.title, unitId: p.unitId ?? null },
      },
      { transaction: t },
    );
    await notifyPermissionHolders(
      ['digitisation.manage'],
      {
        eventType: 'digitisation.project',
        title: `Digitisation project proposed: ${p.code} ${p.title}`.slice(0, 200),
        body: 'A digitisation project is waiting for approval.',
        link: `/staff/digitisation/projects/${p.id}`,
        entityType: 'DigitisationProject',
        entityId: p.id,
      },
      { transaction: t, except: user.id },
    );
    return p;
  });
}

/**
 * Moves a project to another library unit, or gives one to a project created before units were set up.
 *
 * @param {string} id The project.
 * @param {{ unitId: string|null }} changes The new unit.
 * @returns {Promise<object>} The project.
 * @throws {AppError} 404 when the project does not exist, 422 when the unit cannot be chosen.
 */
export async function updateProject(id, { unitId }) {
  return sequelize.transaction(async (t) => {
    const p = await models.DigitisationProject.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw notFound('Project');
    if (p.unitId === unitId) return p;
    await assertUnitUsable(unitId, { required: true, transaction: t });
    const before = { unitId: p.unitId };
    await p.update({ unitId }, { transaction: t });
    await audit(
      {
        action: 'digitisation.project_updated',
        resourceType: 'DigitisationProject',
        resourceId: p.id,
        before,
        after: { unitId },
      },
      { transaction: t },
    );
    return p;
  });
}

/**
 * Lists the statuses a user may move a project to now: none without "digitisation.manage", and not approval of a
 * project they proposed while the "separate approver" setting is on.
 *
 * @param {object} p The project.
 * @param {object} user The principal.
 * @returns {Promise<string[]>}
 */
export async function projectStatusesFor(p, user) {
  if (!user.permissions.has('digitisation.manage')) return [];
  const separate = await getSetting('workflow.separateApprover');
  return projectWorkflow
    .actions(p.status)
    .filter((a) => !(a === 'approve' && separate && p.createdById === user.id))
    .map((a) => projectWorkflow.transitions[a].to);
}

/**
 * Moves a project to a new status. Approval needs someone other than the proposer while the "separate approver"
 * setting is on.
 *
 * @param {string} id The project.
 * @param {string} status The new status.
 * @param {object} user The principal.
 * @param {string} [reason] Explanation recorded in the audit trail.
 * @returns {Promise<object>} The updated project.
 * @throws {AppError} 400 when the move is not allowed, 403 when the approver proposed the project.
 */
export async function setProjectStatus(id, status, user, reason) {
  return sequelize.transaction(async (t) => {
    const p = await models.DigitisationProject.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw notFound('Project');
    const action = PROJECT_ACTION_FOR_STATUS[status];
    projectWorkflow.assert(p.status, action, `A ${p.status} project cannot become ${status}`);
    if (status === 'approved' && p.createdById === user.id && (await getSetting('workflow.separateApprover')))
      throw forbidden('Another person must approve a project you proposed');
    if (status === 'completed') {
      const open = await models.DigitisationBatch.count({
        where: { projectId: id, status: OPEN_BATCH_STATUSES },
        transaction: t,
      });
      if (open)
        throw conflict(`${open} batch${open === 1 ? ' is' : 'es are'} still open. Complete or fail them first.`);
    }
    if (status === 'cancelled') {
      const started = await models.DigitisationBatch.count({
        where: { projectId: id, status: OPEN_BATCH_STATUSES.filter((s) => s !== 'planned') },
        transaction: t,
      });
      if (started) throw conflict('Batches in this project are under way. Complete or fail them first.');
      // Planned batches never started; they close with the project, each with its own record in the audit trail
      // (which is the batch's history).
      const planned = await models.DigitisationBatch.findAll({
        where: { projectId: id, status: 'planned' },
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      for (const b of planned) {
        const to = batchWorkflow.next(b.status, 'cancelled_with_project');
        await b.update({ status: to, completedAt: new Date() }, { transaction: t });
        await audit(
          {
            action: 'digitisation.batch_cancelled_with_project',
            resourceType: 'DigitisationBatch',
            resourceId: b.id,
            before: { status: 'planned' },
            after: { status: to },
            reason: `Project ${p.code} was cancelled${reason ? `: ${reason}` : ''}`.slice(0, 2000),
          },
          { transaction: t },
        );
      }
    }
    const before = p.status;
    await p.update(
      { status, ...(status === 'approved' && { approvedById: user.id, approvedAt: new Date() }) },
      { transaction: t },
    );
    await audit(
      {
        action: `digitisation.project_${status}`,
        resourceType: 'DigitisationProject',
        resourceId: id,
        before: { status: before },
        after: { status },
        reason,
      },
      { transaction: t },
    );
    if (status === 'approved')
      await notifyUsers(
        [p.createdById].filter((u) => u !== user.id),
        {
          eventType: 'digitisation.project',
          title: `Digitisation project approved: ${p.code} ${p.title}`.slice(0, 200),
          body: 'Batches can now be planned.',
          link: `/staff/digitisation/projects/${p.id}`,
          entityType: 'DigitisationProject',
          entityId: p.id,
        },
        { transaction: t },
      );
    return p;
  });
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Batches                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------ */

/**
 * Checks that a user may be the capture operator of a batch: an active staff member holding "digitisation.capture".
 *
 * @param {string} userId The proposed operator.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @throws {AppError} 400 when the user cannot capture.
 */
async function assertOperator(userId, t) {
  const u = await models.User.findOne({
    where: { id: userId, status: 'active', userType: 'staff' },
    include: [
      {
        model: models.Role,
        as: 'roles',
        required: true,
        through: { attributes: [] },
        include: [
          {
            model: models.Permission,
            as: 'permissions',
            required: true,
            where: { code: ['digitisation.capture', 'digitisation.manage'] },
            through: { attributes: [] },
          },
        ],
      },
    ],
    transaction: t,
  });
  if (!u) throw badRequest('The operator must be an active member of staff who can capture');
}

/**
 * Plans a batch in an approved or active project (and activates an approved project). The operator, if any, is
 * told.
 *
 * @param {string} projectId The project.
 * @param {object} data Validated batch details: operator, capture settings and OCR settings.
 * @param {object} user The principal.
 * @returns {Promise<object>} The new batch with its number (DB/2026/0001).
 * @throws {AppError} 404 when the project does not exist, 400 when it is not approved.
 */
export async function createBatch(projectId, data, user) {
  return sequelize.transaction(async (t) => {
    const p = await models.DigitisationProject.findByPk(projectId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw notFound('Project');
    if (!['approved', 'active'].includes(p.status))
      throw badRequest('Batches can be planned only in approved projects');
    if (data.operatorId) await assertOperator(data.operatorId, t);
    const b = await models.DigitisationBatch.create(
      { ...data, projectId, batchNumber: await nextReference('DB', { transaction: t }), status: 'planned' },
      { transaction: t },
    );
    if (projectWorkflow.can(p.status, 'first_batch_planned')) {
      const to = projectWorkflow.next(p.status, 'first_batch_planned');
      await p.update({ status: to }, { transaction: t });
      await audit(
        {
          action: 'digitisation.project_active',
          resourceType: 'DigitisationProject',
          resourceId: p.id,
          before: { status: 'approved' },
          after: { status: to },
          reason: `First batch planned (${b.batchNumber})`,
        },
        { transaction: t },
      );
    }
    await audit(
      {
        action: 'digitisation.batch_created',
        resourceType: 'DigitisationBatch',
        resourceId: b.id,
        after: { batchNumber: b.batchNumber, projectId, operatorId: b.operatorId },
      },
      { transaction: t },
    );
    if (b.operatorId && b.operatorId !== user.id)
      await notifyUsers(
        [b.operatorId],
        {
          eventType: 'digitisation.assigned',
          title: `Digitisation batch assigned: ${b.batchNumber}`,
          body: p.title,
          link: batchLink(b),
          entityType: 'DigitisationBatch',
          entityId: b.id,
        },
        { transaction: t },
      );
    return b;
  });
}

/**
 * Changes a batch's operator or capture settings while it is still planned.
 *
 * @param {string} id The batch.
 * @param {object} data Validated changes.
 * @param {object} user The principal.
 * @returns {Promise<object>} The batch.
 */
export async function updateBatch(id, data, user) {
  return sequelize.transaction(async (t) => {
    const b = await models.DigitisationBatch.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!b) throw notFound('Batch');
    if (!['planned', 'in_progress', 'rework_required'].includes(b.status))
      throw conflict('A batch can be changed only before it is sent for processing');
    if (data.operatorId) await assertOperator(data.operatorId, t);
    const before = b.get({ plain: true });
    await b.update(data, { transaction: t });
    await audit(
      {
        action: 'digitisation.batch_updated',
        resourceType: 'DigitisationBatch',
        resourceId: id,
        before: Object.fromEntries(Object.keys(data).map((k) => [k, before[k]])),
        after: data,
      },
      { transaction: t },
    );
    if (data.operatorId && data.operatorId !== before.operatorId && data.operatorId !== user.id)
      await notifyUsers(
        [data.operatorId],
        {
          eventType: 'digitisation.assigned',
          title: `Digitisation batch assigned: ${b.batchNumber}`,
          link: batchLink(b),
          entityType: 'DigitisationBatch',
          entityId: b.id,
        },
        { transaction: t },
      );
    return b;
  });
}

/**
 * Moves items into the Digitisation stage when their batch's capture starts (or when they join a batch already
 * under way). Items already at that stage are left as they are.
 *
 * @param {object} b The batch.
 * @param {object[]} items Library items.
 * @param {object} user The principal.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @returns {Promise<void>}
 */
async function takeIntoDigitisation(b, items, user, t) {
  for (const item of items) {
    if (item.status === 'digitisation') continue;
    const fromStatus = item.status;
    const to = itemWorkflow.next(fromStatus, 'batch_capture');
    await item.update({ status: to, needsDigitisation: true }, { transaction: t });
    await models.ItemEvent.create(
      {
        itemId: item.id,
        action: 'batch_capture_started',
        fromStatus,
        toStatus: 'digitisation',
        note: `Capture started in batch ${b.batchNumber}`,
        userId: user.id,
      },
      { transaction: t },
    );
  }
}

/**
 * Says why a record cannot join a batch, or nothing when it can: it must not already be in this batch, must not
 * have gone for approval yet, and must not be in another batch still being worked on.
 *
 * @param {object} item The library item.
 * @param {string} batchId The batch it would join.
 * @param {object[]} already The batch's current entries.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @returns {Promise<string|null>} The reason, worded to follow the record's reference ("is already in this batch").
 */
async function whyNotAddable(item, batchId, already, t) {
  if (already.some((e) => e.itemId === item.id)) return 'is already in this batch';
  if (!ITEM_STAGES_FOR_BATCH.includes(item.status))
    return `is ${item.status.replace(/_/g, ' ')}; only records not yet sent for approval can be digitised`;
  const other = await openEntryFor(item.id, { transaction: t, exceptBatchId: batchId });
  if (other) return `is already in batch ${other.batch.batchNumber}`;
  return null;
}

/**
 * Locks a batch for adding records, checking it can still take them.
 *
 * @param {string} batchId The batch.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @returns {Promise<object>} The batch.
 * @throws {AppError} 404 when it does not exist, 409 when it has been sent for processing.
 */
async function editableBatch(batchId, t) {
  const b = await models.DigitisationBatch.findByPk(batchId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!b) throw notFound('Batch');
  if (!BATCH_EDITABLE.includes(b.status))
    throw conflict('Records can be added only before the batch is sent for processing');
  return b;
}

/**
 * Creates the entries for records already checked, numbered after the batch's existing ones, records the addition
 * in each record's history and the audit trail, and moves the records into digitisation if capture is under way.
 *
 * @param {object} b The locked batch.
 * @param {object[]} items The records, in the order to add them.
 * @param {Map<string, { expectedPages?: number, notes?: string }>} details Optional details by record.
 * @param {object[]} already The batch's current entries.
 * @param {object} user The principal.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @param {string} [note] History note, when added other than one by one.
 * @returns {Promise<object[]>} The new entries.
 */
async function insertEntries(b, items, details, already, user, t, note) {
  let sequence = already.reduce((n, e) => Math.max(n, e.sequence), 0);
  const created = [];
  for (const item of items) {
    const e = details.get(item.id) || {};
    sequence += 1;
    created.push(
      await models.DigitisationItem.create(
        {
          batchId: b.id,
          itemId: item.id,
          sequence,
          label: itemName(item),
          expectedPages: e.expectedPages ?? null,
          notes: e.notes ?? null,
        },
        { transaction: t },
      ),
    );
    await models.ItemEvent.create(
      {
        itemId: item.id,
        action: 'added_to_batch',
        note: note ?? `Added to digitisation batch ${b.batchNumber}`,
        userId: user.id,
      },
      { transaction: t },
    );
  }
  if (['in_progress', 'rework_required'].includes(b.status)) await takeIntoDigitisation(b, items, user, t);
  await audit(
    {
      action: 'digitisation.items_added',
      resourceType: 'DigitisationBatch',
      resourceId: b.id,
      after: { items: items.map((i) => i.referenceCode) },
    },
    { transaction: t },
  );
  return created;
}

/**
 * Adds library items to a batch that has not yet been sent for processing. Entries are numbered after the existing
 * ones. Each item must be before approval and not in another open batch. If capture is already under way the
 * items move to the Digitisation stage at once.
 *
 * @param {string} batchId The batch.
 * @param {Array<{ itemId: string, expectedPages?: number, notes?: string }>} entries Items to add.
 * @param {object} user The principal.
 * @returns {Promise<object[]>} The new entries.
 * @throws {AppError} 409 when the batch cannot take items, 422 naming each item that cannot join.
 */
export async function addItems(batchId, entries, user) {
  return sequelize.transaction(async (t) => {
    const b = await editableBatch(batchId, t);
    const ids = [...new Set(entries.map((e) => e.itemId))];
    const items = await models.Item.findAll({ where: { id: ids }, transaction: t, lock: t.LOCK.UPDATE });
    const byId = new Map(items.map((i) => [i.id, i]));
    const already = await models.DigitisationItem.findAll({ where: { batchId }, transaction: t });
    const problems = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (!item) {
        problems.push({ path: id, message: 'Record not found' });
        continue;
      }
      const why = await whyNotAddable(item, batchId, already, t);
      if (why) problems.push({ path: item.referenceCode, message: `${item.referenceCode} ${why}` });
    }
    if (problems.length) throw validationError(problems, 'Some records cannot be added to this batch');
    const details = new Map(entries.map((e) => [e.itemId, e]));
    return insertEntries(
      b,
      ids.map((id) => byId.get(id)),
      details,
      already,
      user,
      t,
    );
  });
}

/**
 * Adds every record made from an accession that is ready to be digitised, and lists the others with the reason:
 * recordings (transcribed, not scanned), records already gone for approval or published, and records already in
 * this or another open batch. The same rules as adding records one by one; nothing undescribed is pulled in, as
 * only the accession's catalogued records are considered.
 *
 * @param {string} batchId The batch.
 * @param {string} accessionId The accession.
 * @param {object} user The principal.
 * @returns {Promise<{ added: Array<{ id: string, referenceCode: string, title: string }>,
 *   skipped: Array<{ id: string, referenceCode: string, title: string, reason: string }> }>}
 * @throws {AppError} 404 for an unknown batch or accession, 409 when the batch cannot take records.
 */
export async function addAccessionRecords(batchId, accessionId, user) {
  return sequelize.transaction(async (t) => {
    const b = await editableBatch(batchId, t);
    const accession = await models.Accession.findByPk(accessionId, { attributes: ['id', 'number'], transaction: t });
    if (!accession) throw notFound('Accession');
    const lines = await models.AccessionItem.findAll({
      where: { accessionId, itemId: { [Op.ne]: null } },
      attributes: ['itemId', 'lineNumber'],
      order: [['lineNumber', 'ASC']],
      transaction: t,
    });
    const ids = [...new Set(lines.map((l) => l.itemId))];
    const items = ids.length
      ? await models.Item.findAll({ where: { id: ids }, transaction: t, lock: t.LOCK.UPDATE })
      : [];
    const byId = new Map(items.map((i) => [i.id, i]));
    const already = await models.DigitisationItem.findAll({ where: { batchId }, transaction: t });
    const ready = [];
    const skipped = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (!item) continue;
      const why =
        item.itemType === 'recording'
          ? 'is a recording: it is transcribed, not scanned'
          : await whyNotAddable(item, batchId, already, t);
      if (why) skipped.push({ id: item.id, referenceCode: item.referenceCode, title: item.title, reason: why });
      else ready.push(item);
    }
    if (ready.length)
      await insertEntries(
        b,
        ready,
        new Map(),
        already,
        user,
        t,
        `Added to digitisation batch ${b.batchNumber} from accession ${accession.number}`,
      );
    const brief = (i) => ({ id: i.id, referenceCode: i.referenceCode, title: i.title });
    return { added: ready.map(brief), skipped };
  });
}

/**
 * Where each record stands in digitisation, for the accession page: "recording" (transcribed, not scanned),
 * "in_batch" (in a batch still being worked on), "digitised" (has usable scans), "waiting" (sent for digitisation,
 * not yet in a batch) or "not_sent".
 *
 * @param {string[]} itemIds The records.
 * @returns {Promise<Map<string, { stage: string, scans: number,
 *   batch: { id: string, batchNumber: string, status: string, entryStatus: string }|null }>>}
 */
export async function digitisationStates(itemIds) {
  const result = new Map();
  if (!itemIds.length) return result;
  const [items, scans, entries] = await Promise.all([
    models.Item.findAll({ where: { id: itemIds }, attributes: ['id', 'itemType', 'needsDigitisation'] }),
    models.ItemFile.findAll({
      where: { itemId: itemIds, status: USABLE_FILE },
      attributes: ['itemId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      group: ['itemId'],
      raw: true,
    }),
    models.DigitisationItem.findAll({
      where: { itemId: itemIds },
      attributes: ['itemId', 'status', 'createdAt'],
      include: [{ model: models.DigitisationBatch, as: 'batch', attributes: ['id', 'batchNumber', 'status'] }],
      order: [['createdAt', 'DESC']],
    }),
  ]);
  const scanCount = new Map(scans.map((r) => [r.itemId, Number(r.n)]));
  for (const item of items) {
    const entry = entries.find((e) => e.itemId === item.id);
    const open = entry && OPEN_BATCH_STATUSES.includes(entry.batch.status);
    const n = scanCount.get(item.id) || 0;
    const stage =
      item.itemType === 'recording'
        ? 'recording'
        : open
          ? 'in_batch'
          : n > 0
            ? 'digitised'
            : item.needsDigitisation
              ? 'waiting'
              : 'not_sent';
    result.set(item.id, {
      stage,
      scans: n,
      batch: entry
        ? {
            id: entry.batch.id,
            batchNumber: entry.batch.batchNumber,
            status: entry.batch.status,
            entryStatus: entry.status,
          }
        : null,
    });
  }
  return result;
}

/**
 * Takes an entry out of a batch that has not started capture.
 *
 * @param {string} entryId The batch entry.
 * @param {object} user The principal.
 * @returns {Promise<void>}
 */
export async function removeItem(entryId, user) {
  return sequelize.transaction(async (t) => {
    const entry = await models.DigitisationItem.findByPk(entryId, {
      transaction: t,
      include: [
        { model: models.DigitisationBatch, as: 'batch' },
        { model: models.Item, as: 'item', attributes: ['id', 'referenceCode'] },
      ],
    });
    if (!entry) throw notFound('Batch entry');
    if (entry.batch.status !== 'planned') throw conflict('Records can be taken out only before capture starts');
    await entry.destroy({ transaction: t });
    await models.ItemEvent.create(
      {
        itemId: entry.itemId,
        action: 'removed_from_batch',
        note: `Taken out of digitisation batch ${entry.batch.batchNumber}`,
        userId: user.id,
      },
      { transaction: t },
    );
    await audit(
      {
        action: 'digitisation.item_removed',
        resourceType: 'DigitisationBatch',
        resourceId: entry.batchId,
        before: { item: entry.item?.referenceCode },
      },
      { transaction: t },
    );
  });
}

/**
 * Summarises a batch's progress: entries captured, passed or failed review, the items' scans and their processing
 * and OCR state, expected and captured pages, and the share of entries finished.
 *
 * @param {string} batchId The batch.
 * @returns {Promise<object>} The progress figures.
 */
export async function progress(batchId) {
  const entries = await models.DigitisationItem.findAll({
    where: { batchId },
    attributes: ['id', 'itemId', 'status', 'expectedPages', 'capturedPages'],
  });
  const files = entries.length
    ? await models.ItemFile.findAll({
        where: { itemId: entries.map((e) => e.itemId), deletedAt: null },
        attributes: ['id', 'status', 'ocrStatus', 'qaStatus'],
      })
    : [];
  const done = entries.filter((e) => ['qa_passed', 'skipped'].includes(e.status)).length;
  return {
    items: entries.length,
    captured: entries.filter((e) => e.status !== 'pending').length,
    qaPassed: entries.filter((e) => e.status === 'qa_passed').length,
    qaFailed: entries.filter((e) => ['qa_failed', 'rework'].includes(e.status)).length,
    files: files.length,
    filesProcessing: files.filter((f) => f.status === 'processing').length,
    filesFailed: files.filter((f) => ['failed', 'quarantined'].includes(f.status)).length,
    ocrPending: files.filter((f) => ['pending', 'running'].includes(f.ocrStatus)).length,
    ocrFailed: files.filter((f) => f.ocrStatus === 'failed').length,
    expectedPages: entries.reduce((n, e) => n + (e.expectedPages || 0), 0),
    capturedPages: entries.reduce((n, e) => n + (e.capturedPages || 0), 0),
    percentComplete: entries.length ? Math.round((done / entries.length) * 100) : 0,
  };
}

/**
 * Lists the batch actions this user may take now.
 *
 * @param {object} b The batch.
 * @param {object} user The principal.
 * @returns {string[]} Action names.
 */
export function actionsFor(b, user) {
  return batchWorkflow.actions(b.status, (def) => has(user, def.perm));
}

/**
 * Finishes digitisation for the items of a completed batch: each captured item goes for approval, or back to
 * cataloguing when its description is incomplete; a skipped item goes back to cataloguing. The operator is recorded
 * as having sent the item for approval, so the person completing the batch can still approve it.
 *
 * @param {object} b The batch.
 * @param {object[]} entries The batch's entries with their items.
 * @param {object} user The principal.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @returns {Promise<void>}
 */
async function finishItems(b, entries, user, t) {
  // Imported here: the items service imports this module to lock items that are in a batch.
  const { missingFields } = await import('../items/items.service.js');
  const toApproval = [];
  for (const e of entries) {
    const item = await models.Item.findByPk(e.itemId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!item || item.status !== 'digitisation') continue;
    const fromStatus = item.status;
    if (e.status === 'skipped') {
      await item.update({ status: itemWorkflow.next(fromStatus, 'batch_release') }, { transaction: t });
      await models.ItemEvent.create(
        {
          itemId: item.id,
          action: 'batch_skipped',
          fromStatus,
          toStatus: 'cataloguing',
          note: `Skipped in batch ${b.batchNumber}`,
          userId: user.id,
        },
        { transaction: t },
      );
      continue;
    }
    const missing = missingFields(item);
    const toStatus = itemWorkflow.next(fromStatus, 'batch_complete', { missing });
    Object.assign(item, { status: toStatus });
    if (toStatus === 'awaiting_approval')
      Object.assign(item, { submittedById: b.operatorId || user.id, submittedAt: new Date(), returnNote: null });
    await item.save({ transaction: t });
    await models.ItemEvent.create(
      {
        itemId: item.id,
        action: 'finish_digitisation',
        fromStatus,
        toStatus,
        note: missing.length
          ? `Batch ${b.batchNumber} completed. Catalogue incomplete (${missing.map((m) => m.label).join(', ')}), so the record went back to cataloguing.`
          : `Batch ${b.batchNumber} completed.`,
        userId: user.id,
      },
      { transaction: t },
    );
    if (toStatus === 'awaiting_approval') toApproval.push(item);
    else
      await notifyUsers(
        [item.cataloguedById || item.registeredById].filter((id) => id && id !== user.id),
        {
          eventType: 'item.digitisation_completed',
          title: `Scanned: ${itemName(item)}`,
          body: 'Digitisation is finished. The description is incomplete, so the record is back with you.',
          link: `/staff/items/${item.id}`,
          entityType: 'Item',
          entityId: item.id,
        },
        { transaction: t },
      );
  }
  if (toApproval.length)
    await notifyPermissionHolders(
      ['items.approve'],
      {
        eventType: 'item.awaiting_approval',
        title: `Awaiting approval: ${toApproval.length} record${toApproval.length === 1 ? '' : 's'} from batch ${b.batchNumber}`,
        body: toApproval.map(itemName).join('\n').slice(0, 2000),
        link: toApproval.length === 1 ? `/staff/items/${toApproval[0].id}` : '/staff/items?status=awaiting_approval',
        entityType: 'DigitisationBatch',
        entityId: b.id,
      },
      { transaction: t, except: user.id },
    );
}

/**
 * Returns the items of a failed batch to cataloguing.
 *
 * @param {object} b The batch.
 * @param {object[]} entries The batch's entries.
 * @param {object} user The principal.
 * @param {string} reason Why the batch failed.
 * @param {import('sequelize').Transaction} t Current transaction.
 * @returns {Promise<void>}
 */
async function releaseItems(b, entries, user, reason, t) {
  for (const e of entries) {
    const item = await models.Item.findByPk(e.itemId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!item || item.status !== 'digitisation') continue;
    await item.update({ status: itemWorkflow.next(item.status, 'batch_release') }, { transaction: t });
    await models.ItemEvent.create(
      {
        itemId: item.id,
        action: 'batch_failed',
        fromStatus: 'digitisation',
        toStatus: 'cataloguing',
        note: `Batch ${b.batchNumber} failed: ${reason}`.slice(0, 2000),
        userId: user.id,
      },
      { transaction: t },
    );
  }
}

/**
 * Takes a workflow action on a batch, with completeness checks at each stage.
 *
 * - Starting capture needs at least one entry and moves the items to the Digitisation stage.
 * - Sending for processing needs every entry captured or skipped.
 * - Finishing processing needs every scan processed and none failed or quarantined.
 * - Approval needs every entry passed or skipped, by someone other than the operator.
 * - Asking for rework needs a description of what is needed; failed entries must be captured again.
 * - Completing finishes digitisation for each item; failing (with a reason) returns the items to cataloguing.
 *
 * @param {string} batchId The batch.
 * @param {{ action: string, reason?: string }} input The action and an explanation.
 * @param {object} user The principal.
 * @returns {Promise<object>} The updated batch.
 * @throws {AppError} When the action is not permitted, not allowed now, or a check fails.
 */
export async function transitionBatch(batchId, { action, reason }, user) {
  const def = batchWorkflow.transitions[action];
  if (!has(user, def.perm)) throw forbidden();
  return sequelize.transaction(async (t) => {
    const b = await models.DigitisationBatch.findByPk(batchId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!b) throw notFound('Batch');
    batchWorkflow.assert(b.status, action, `A batch that is ${b.status.replace(/_/g, ' ')} cannot do that now`);
    const entries = await models.DigitisationItem.findAll({
      where: { batchId },
      order: [['sequence', 'ASC']],
      transaction: t,
    });
    const fileWhere = (extra) => ({
      itemId: entries.filter((e) => e.status !== 'skipped').map((e) => e.itemId),
      deletedAt: null,
      ...extra,
    });

    if (action === 'start' && !entries.length) throw badRequest('Add records to the batch first');
    if (action === 'submit_capture') {
      const pending = entries.filter((e) => ['pending', 'rework'].includes(e.status));
      if (pending.length)
        throw validationError(
          pending.map((e) => ({ path: `items[${e.sequence}]`, message: `${e.label}: not yet captured` })),
          'Every record must be captured or skipped',
        );
    }
    if (action === 'processing_complete') {
      const processing = await models.ItemFile.count({ where: fileWhere({ status: 'processing' }), transaction: t });
      if (processing) throw badRequest(`${processing} scan${processing === 1 ? ' is' : 's are'} still being processed`);
      const bad = await models.ItemFile.count({
        where: fileWhere({ status: ['failed', 'quarantined'] }),
        transaction: t,
      });
      if (bad)
        throw badRequest(
          `${bad} scan${bad === 1 ? ' has' : 's have'} failed processing or the malware scan. Re-process or remove ${bad === 1 ? 'it' : 'them'} first.`,
        );
    }
    if (action === 'approve') {
      if (b.operatorId === user.id) throw forbidden('The capture operator cannot approve their own batch');
      const notPassed = entries.filter((e) => !['qa_passed', 'skipped'].includes(e.status));
      if (notPassed.length)
        throw validationError(
          notPassed.map((e) => ({
            path: `items[${e.sequence}]`,
            message: `${e.label}: ${e.status.replace(/_/g, ' ')}`,
          })),
          'Every record must pass quality review before the batch is approved',
        );
    }
    if (['request_rework', 'fail'].includes(action) && (!reason || reason.trim().length < 3))
      throw badRequest(action === 'fail' ? 'Say why the batch failed' : 'Describe the rework needed');

    const fromStatus = b.status;
    if (action === 'start') {
      const items = await models.Item.findAll({
        where: { id: entries.map((e) => e.itemId) },
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      await takeIntoDigitisation(b, items, user, t);
      if (!b.captureStartedAt) b.captureStartedAt = new Date();
    }
    if (action === 'request_rework')
      for (const e of entries.filter((x) => entryWorkflow.can(x.status, 'sent_back')))
        await e.update({ status: entryWorkflow.next(e.status, 'sent_back') }, { transaction: t });
    if (action === 'approve') b.qaReviewerId = user.id;
    if (action === 'complete') {
      await finishItems(b, entries, user, t);
      b.completedAt = new Date();
    }
    if (action === 'fail') {
      await releaseItems(b, entries, user, reason, t);
      b.completedAt = new Date();
    }
    b.status = batchWorkflow.next(fromStatus, action);
    await b.save({ transaction: t });
    await audit(
      {
        action: `digitisation.batch_${action}`,
        resourceType: 'DigitisationBatch',
        resourceId: b.id,
        before: { status: fromStatus },
        after: { status: b.status },
        reason,
      },
      { transaction: t },
    );

    const note = { link: batchLink(b), entityType: 'DigitisationBatch', entityId: b.id };
    if (action === 'processing_complete')
      await notifyPermissionHolders(
        ['digitisation.qa'],
        { ...note, eventType: 'digitisation.qa_ready', title: `Batch ready for quality review: ${b.batchNumber}` },
        { transaction: t, except: b.operatorId || user.id },
      );
    if (action === 'request_rework' && b.operatorId)
      await notifyUsers(
        [b.operatorId],
        { ...note, eventType: 'digitisation.rework', title: `Rework needed: ${b.batchNumber}`, body: reason },
        { transaction: t },
      );
    if (action === 'approve' && b.operatorId)
      await notifyUsers(
        [b.operatorId],
        {
          ...note,
          eventType: 'digitisation.assigned',
          title: `Batch passed quality review: ${b.batchNumber}`,
          email: false,
        },
        { transaction: t },
      );
    return b;
  });
}

/**
 * Records that an entry has been captured, or skipped. A captured entry's item must have at least one usable scan,
 * and the batch must be under capture or in rework.
 *
 * @param {string} entryId The batch entry.
 * @param {{ capturedPages?: number, notes?: string, skip?: boolean }} input Pages captured, notes, or whether to
 *   skip the item.
 * @param {object} user The principal.
 * @returns {Promise<object>} The updated entry.
 */
export async function markCaptured(entryId, { capturedPages, notes, skip }, user) {
  return sequelize.transaction(async (t) => {
    const entry = await models.DigitisationItem.findByPk(entryId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
      include: [{ model: models.DigitisationBatch, as: 'batch' }],
    });
    if (!entry) throw notFound('Batch entry');
    if (!['in_progress', 'rework_required'].includes(entry.batch.status))
      throw badRequest('Start capture on the batch before recording it');
    if (!skip) {
      const files = await models.ItemFile.count({
        where: { itemId: entry.itemId, deletedAt: null, status: USABLE_FILE },
        transaction: t,
      });
      if (!files) throw badRequest('Upload the scans for this record first');
    }
    const to = entryWorkflow.next(entry.status, skip ? 'skip' : 'capture');
    await entry.update(
      {
        status: to,
        capturedPages: capturedPages ?? entry.capturedPages,
        notes: notes ?? entry.notes,
      },
      { transaction: t },
    );
    await audit(
      {
        action: skip ? 'digitisation.item_skipped' : 'digitisation.item_captured',
        resourceType: 'DigitisationItem',
        resourceId: entryId,
        metadata: { batchId: entry.batchId, itemId: entry.itemId, capturedPages, by: user.id },
        reason: notes,
      },
      { transaction: t },
    );
    return entry;
  });
}

/**
 * Records a quality review of an entry in a batch under quality review. The reviewer must not be the operator, and
 * a failing review needs comments. The outcome is copied to the item's scans (or the one named), so scans that
 * failed review cannot be published. Failed entries are captured again during rework, with new scans rather than
 * overwritten ones.
 *
 * @param {string} entryId The batch entry.
 * @param {{ outcome: 'pass'|'fail'|'rework', checks?: object, comments?: string, fileId?: string }} input The review.
 * @param {object} user The reviewer.
 * @returns {Promise<object>} The updated entry.
 */
export async function reviewItem(entryId, { outcome, checks, comments, fileId }, user) {
  return sequelize.transaction(async (t) => {
    const entry = await models.DigitisationItem.findByPk(entryId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
      include: [{ model: models.DigitisationBatch, as: 'batch' }],
    });
    if (!entry) throw notFound('Batch entry');
    if (entry.batch.status !== 'quality_review') throw badRequest('The batch is not in quality review');
    if (entry.batch.operatorId === user.id) throw forbidden('The capture operator cannot review their own work');
    if (entry.status === 'skipped') throw badRequest('This record was skipped and has nothing to review');
    if (outcome !== 'pass' && !comments) throw validationError([{ path: 'comments', message: 'Explain what failed' }]);
    if (
      fileId &&
      !(await models.ItemFile.findOne({ where: { id: fileId, itemId: entry.itemId, deletedAt: null }, transaction: t }))
    )
      throw notFound('Scan');
    await models.QualityAssuranceReview.create(
      { batchId: entry.batchId, digitisationItemId: entryId, fileId, reviewerId: user.id, outcome, checks, comments },
      { transaction: t },
    );
    await entry.update({ status: entryWorkflow.next(entry.status, REVIEW_ACTION[outcome]) }, { transaction: t });
    await models.ItemFile.update(
      { qaStatus: scanQaWorkflow.transitions[outcome === 'pass' ? 'passed' : 'failed'].to },
      { where: { itemId: entry.itemId, deletedAt: null, ...(fileId && { id: fileId }) }, transaction: t },
    );
    await audit(
      {
        action: `digitisation.qa_${outcome}`,
        resourceType: 'DigitisationItem',
        resourceId: entryId,
        after: { outcome, checks, fileId },
        reason: comments,
      },
      { transaction: t },
    );
    return entry;
  });
}
