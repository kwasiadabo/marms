/**
 * Accessions, ported from UG-ARMS: recording what the Manhyia Archives receives, deciding what is taken into custody,
 * and making records of it in the catalogue.
 *
 * The depositing bodies (the councils, the Asantehene's offices, families and private donors) are not users of the
 * system, so archives staff record each transfer or donation for them: who it came from, the authority for it, what
 * arrived line by line, its condition, and the supporting documents. Information the Senior Archivist needs to decide
 * is checked before the accession can be submitted, and each missing piece is named with a hint. The Senior Archivist
 * approves (accepting or refusing each line), queries or rejects it, never for an accession they recorded or
 * submitted. A quarantined accession cannot be approved. Accepted lines then become records placed in a class, with
 * their archival references numbered on from the last in the class, or are added to records already in the catalogue;
 * once every accepted line is accounted for the accession is closed. The acknowledgement given to the depositor is
 * printed from the accession.
 *
 * @author Kwasi Adabo Boakye
 */

import fs from 'node:fs';
import { Op, UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { AppError, badRequest, conflict, forbidden, notFound, validationError } from '../../utils/errors.js';
import { audit, diff } from '../../services/audit.service.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { notifyPermissionHolders, notifyUsers } from '../../services/notification.service.js';
import { detectType, sha256File } from '../../services/upload.service.js';
import { storage, buildKey } from '../../services/storage/index.js';
import { scanFile } from '../../integrations/clamav.js';
import { containsPattern } from '../../utils/search.js';
import { pageParams } from '../../utils/pagination.js';
import { accessionWorkflow, EDITABLE } from '../../workflows/accession.workflow.js';
import { registerItem } from '../items/items.service.js';
import { digitisationStates } from '../digitisation/digitisation.service.js';
import { nextArchivalReference } from '../units/units.service.js';
import { readYears } from '../units/classListImport.js';

const users = (...keys) => keys.map((as) => ({ model: models.User, as, attributes: ['id', 'fullName'] }));
const bodyInclude = {
  model: models.DepositingBody,
  as: 'depositingBody',
  attributes: ['id', 'name', 'kind', 'unitId'],
};
const unitInclude = { model: models.Unit, as: 'unit', attributes: ['id', 'code', 'name'] };
const can = (user, perm) => user.permissions.has(perm);

/**
 * The name of the body or person an accession came from, read separately so the accession row can be locked alone.
 *
 * @param {object} a The accession.
 * @param {import('sequelize').Transaction} [transaction]
 * @returns {Promise<string|null>}
 */
async function sourceName(a, transaction) {
  if (!a.depositingBodyId) return a.donorName || null;
  const body = await models.DepositingBody.findByPk(a.depositingBodyId, { attributes: ['name'], transaction });
  return body?.name || a.donorName || null;
}

// Accessions still being worked on: not yet rejected or closed.
const IN_HAND = ['draft', 'submitted', 'queried', 'approved'];

// Supporting documents: letters, deeds and lists, as PDF, scans or office documents.
export const DOCUMENT_MEDIA = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/tiff',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

// ---------------------------------------------------------------------------------------------------------------
// Depositing bodies

/**
 * The depositing bodies, in name order; retired ones only when asked for.
 *
 * @param {{ all?: boolean }} [options]
 * @returns {Promise<object[]>}
 */
export async function listBodies({ all = false } = {}) {
  const bodies = await models.DepositingBody.findAll({
    where: all ? {} : { active: true },
    include: [unitInclude],
    order: [['name', 'ASC']],
  });
  const counts = await models.Accession.findAll({
    attributes: ['depositingBodyId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
    where: { depositingBodyId: { [Op.ne]: null } },
    group: ['depositingBodyId'],
    raw: true,
  });
  const byBody = Object.fromEntries(counts.map((c) => [c.depositingBodyId, Number(c.n)]));
  return bodies.map((b) => ({ ...b.toJSON(), accessionCount: byBody[b.id] || 0 }));
}

/**
 * Adds or changes a depositing body.
 *
 * @param {string|null} id The body to change, or null to add one.
 * @param {object} data Validated details.
 * @returns {Promise<object>}
 * @throws {AppError} 409 when another body has the same name.
 */
export async function saveBody(id, data) {
  try {
    return await sequelize.transaction(async (t) => {
      if (!id) {
        const body = await models.DepositingBody.create(data, { transaction: t });
        await audit(
          { action: 'depositing_body.create', resourceType: 'DepositingBody', resourceId: body.id, after: data },
          { transaction: t },
        );
        return body;
      }
      const body = await models.DepositingBody.findByPk(id, { transaction: t });
      if (!body) throw notFound('Depositing body');
      const before = body.toJSON();
      await body.update(data, { transaction: t });
      await audit(
        { action: 'depositing_body.update', resourceType: 'DepositingBody', resourceId: id, ...diff(before, body) },
        { transaction: t },
      );
      return body;
    });
  } catch (err) {
    if (err instanceof UniqueConstraintError) throw conflict('There is already a depositing body with that name');
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// What the Senior Archivist needs to decide

/**
 * Names each piece of information the Senior Archivist needs that is not yet recorded, with a hint for filling it in
 * and the fields that fix it.
 *
 * @param {object} a The accession.
 * @param {object[]} lines Its lines.
 * @returns {Array<{ key: string, label: string, hint: string, fields: string[] }>}
 */
export function describeMissing(a, lines) {
  const out = [];
  const add = (key, label, hint, fields) => out.push({ key, label, hint, fields });
  if (!a.receivedDate)
    add('receivedDate', 'Date received', 'The day the archives took the material in.', ['receivedDate']);
  if (!a.depositingBodyId && !a.donorName)
    add('source', 'Received from', 'Choose the depositing body, or name the donor or depositor.', [
      'depositingBodyId',
      'donorName',
    ]);
  if (!a.authority)
    add(
      'authority',
      'Authority',
      a.method === 'donation'
        ? 'The deed of gift or the letter offering the papers.'
        : 'The transfer letter or council minute that sends the records to the archives.',
      ['authority'],
    );
  if (!a.extent && !a.quantity)
    add('extent', 'Extent', 'How much arrived, for example 3 boxes or 0.5 metres of files.', ['extent', 'quantity']);
  if (!a.physicalCondition)
    add('physicalCondition', 'Condition', 'The state of the material on arrival: damp, mould, insects, torn files.', [
      'physicalCondition',
    ]);
  if (!lines.length) add('lines', 'What was received', 'List what arrived, one line per file, volume or bundle.', []);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Reading

/**
 * The accessions, newest first, filtered by status ("open" for those still in hand), depositing body or words in the
 * number, title or source, with the number in each status.
 *
 * @param {{ status?: string, depositingBodyId?: string, q?: string, page: number, pageSize: number }} query
 * @returns {Promise<{ rows: object[], count: number, statusCounts: Record<string, number> }>}
 */
export async function listAccessions({ status, depositingBodyId, q, page, pageSize }) {
  const base = {};
  if (depositingBodyId) base.depositingBodyId = depositingBodyId;
  if (q)
    base[Op.or] = [
      { number: { [Op.like]: containsPattern(q) } },
      { title: { [Op.like]: containsPattern(q) } },
      { donorName: { [Op.like]: containsPattern(q) } },
      { '$depositingBody.name$': { [Op.like]: containsPattern(q) } },
    ];
  const [result, counts] = await Promise.all([
    models.Accession.findAndCountAll({
      where: status ? { ...base, status: status === 'open' ? IN_HAND : status } : base,
      include: [bodyInclude, ...users('createdBy')],
      order: [['createdAt', 'DESC']],
      distinct: true,
      subQuery: false,
      ...pageParams({ page, pageSize }),
    }),
    models.Accession.findAll({
      where: base,
      include: [{ ...bodyInclude, attributes: [] }],
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('Accession.id')), 'n']],
      group: ['Accession.status'],
      raw: true,
    }),
  ]);
  const ids = result.rows.map((r) => r.id);
  const lineCounts = ids.length
    ? await models.AccessionItem.findAll({
        where: { accessionId: ids },
        attributes: ['accessionId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
        group: ['accessionId'],
        raw: true,
      })
    : [];
  const linesBy = Object.fromEntries(lineCounts.map((c) => [c.accessionId, Number(c.n)]));
  return {
    rows: result.rows.map((r) => ({ ...r.toJSON(), lineCount: linesBy[r.id] || 0 })),
    count: result.count,
    statusCounts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
  };
}

/**
 * Loads an accession, or fails with 404.
 *
 * @param {string} id The accession.
 * @param {object} [options] Sequelize options, such as a transaction and lock.
 * @returns {Promise<object>}
 */
async function load(id, options = {}) {
  const a = await models.Accession.findByPk(id, options);
  if (!a) throw notFound('Accession');
  return a;
}

/**
 * The lines of an accession in order.
 *
 * @param {string} accessionId The accession.
 * @param {{ transaction?: import('sequelize').Transaction, withItems?: boolean }} [options]
 * @returns {Promise<object[]>}
 */
const linesOf = (accessionId, { transaction, withItems = false } = {}) =>
  models.AccessionItem.findAll({
    where: { accessionId },
    include: withItems
      ? [
          {
            model: models.Item,
            as: 'item',
            attributes: ['id', 'referenceCode', 'archivalReference', 'title', 'status'],
          },
        ]
      : [],
    order: [['lineNumber', 'ASC']],
    transaction,
  });

/**
 * Tells which workflow actions the user may take on an accession now. Deciding is not offered to whoever recorded or
 * submitted it, recalling only to them, and closing only once every accepted line is accounted for.
 *
 * @param {object} a The accession.
 * @param {object} user The principal.
 * @param {{ unarranged: number }} counts Accepted lines not yet made into records.
 * @returns {string[]}
 */
function actionsFor(a, user, { unarranged }) {
  return accessionWorkflow.actions(a.status, (def, action) => {
    if (!can(user, def.perm)) return false;
    if (def.decision && [a.createdById, a.submittedById].includes(user.id)) return false;
    if (action === 'recall' && ![a.createdById, a.submittedById].includes(user.id)) return false;
    if (action === 'close' && unarranged) return false;
    return true;
  });
}

/**
 * Lists the accessions that have records (made from their lines or linked to them), newest first, with only their
 * number, title and status: what someone needs to pick one when filtering records or digitising an accession.
 *
 * @returns {Promise<Array<{ id: string, number: string, title: string, status: string }>>}
 */
export async function listAccessionsWithRecords() {
  const lines = await models.AccessionItem.findAll({
    where: { itemId: { [Op.ne]: null } },
    attributes: ['accessionId'],
    group: ['accessionId'],
    raw: true,
  });
  if (!lines.length) return [];
  return models.Accession.findAll({
    where: { id: lines.map((l) => l.accessionId) },
    attributes: ['id', 'number', 'title', 'status'],
    order: [['createdAt', 'DESC']],
  });
}

/**
 * One accession with everything its page shows: source, people, lines with the records made from them, documents
 * (without their storage keys), missing information, counts and the actions open to the user.
 *
 * @param {string} id The accession.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function getAccession(id, user) {
  const a = await models.Accession.findByPk(id, {
    include: [
      { ...bodyInclude, attributes: ['id', 'name', 'kind', 'unitId', 'contactPerson', 'phone', 'address'] },
      unitInclude,
      ...users('createdBy', 'receivedBy', 'submittedBy', 'decidedBy'),
      {
        model: models.AccessionDocument,
        as: 'documents',
        attributes: { exclude: ['storageKey'] },
        include: users('uploadedBy'),
      },
    ],
  });
  if (!a) throw notFound('Accession');
  const lines = await linesOf(id, { withItems: true });
  const accepted = lines.filter((l) => l.status === 'accepted');
  const counts = {
    lines: lines.length,
    accepted: accepted.length,
    rejected: lines.filter((l) => l.status === 'rejected').length,
    arranged: accepted.filter((l) => l.itemId).length,
    unarranged: accepted.filter((l) => !l.itemId).length,
  };
  const missing = describeMissing(a, lines);
  // Where each record made from the accession stands in digitisation, and how many are at each stage.
  const states = await digitisationStates([...new Set(lines.map((l) => l.itemId).filter(Boolean))]);
  const digitisation = { records: Object.fromEntries(states), counts: {} };
  for (const st of states.values()) digitisation.counts[st.stage] = (digitisation.counts[st.stage] || 0) + 1;
  return {
    ...a.toJSON(),
    documents: [...a.documents].sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt)),
    lines,
    counts,
    digitisation,
    missing,
    editable: EDITABLE.includes(a.status) && can(user, 'accessions.create'),
    actions: actionsFor(a, user, counts),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Recording

/**
 * Checks a chosen depositing body exists and is not retired.
 *
 * @param {string|null|undefined} id The body.
 * @param {import('sequelize').Transaction} [transaction]
 * @returns {Promise<void>}
 */
async function assertBodyUsable(id, transaction) {
  if (!id) return;
  const body = await models.DepositingBody.findByPk(id, { transaction });
  if (!body) throw validationError([{ path: 'depositingBodyId', message: 'Choose a depositing body from the list' }]);
  if (!body.active)
    throw validationError([{ path: 'depositingBodyId', message: `${body.name} has been retired. Choose another.` }]);
}

/**
 * Records a new accession as a draft, numbered ACC/2026/0001 and so on. The record group defaults to the one the
 * depositing body's records usually go into, and the person receiving it to the person recording it.
 *
 * @param {object} data Validated details.
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function createAccession(data, user) {
  await assertBodyUsable(data.depositingBodyId);
  const body = data.depositingBodyId ? await models.DepositingBody.findByPk(data.depositingBodyId) : null;
  return sequelize.transaction(async (t) => {
    const a = await models.Accession.create(
      {
        ...data,
        unitId: data.unitId ?? body?.unitId ?? null,
        number: await nextReference('ACC', { transaction: t }),
        status: 'draft',
        receivedById: data.receivedById ?? user.id,
        createdById: user.id,
      },
      { transaction: t },
    );
    await audit(
      {
        action: 'accession.create',
        resourceType: 'Accession',
        resourceId: a.id,
        after: { number: a.number, title: a.title, method: a.method, source: body?.name || a.donorName },
      },
      { transaction: t },
    );
    return a;
  });
}

/**
 * Saves changes to a draft or queried accession. Refused when someone else has saved it since it was opened.
 *
 * @param {string} id The accession.
 * @param {object} data Validated changes, with the version the editor started from.
 * @returns {Promise<object>}
 */
export async function updateAccession(id, { version, ...changes }) {
  return sequelize.transaction(async (t) => {
    const a = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!EDITABLE.includes(a.status)) throw forbidden('Only a draft or queried accession can be changed');
    if (a.version !== version)
      throw conflict('Someone else has saved this accession since you opened it. Reload it to see their changes.');
    if (changes.depositingBodyId && changes.depositingBodyId !== a.depositingBodyId)
      await assertBodyUsable(changes.depositingBodyId, t);
    const before = a.toJSON();
    await a.update(changes, { transaction: t });
    await audit(
      { action: 'accession.update', resourceType: 'Accession', resourceId: id, ...diff(before, a) },
      { transaction: t },
    );
    return a;
  });
}

/**
 * Saves the lines of a draft or queried accession: existing lines (with their id) are changed, new ones added, and
 * lines no longer listed removed. Lines are numbered in the order given.
 *
 * @param {string} id The accession.
 * @param {object[]} lines The lines in order.
 * @returns {Promise<object[]>} The saved lines.
 */
export async function saveLines(id, lines) {
  return sequelize.transaction(async (t) => {
    const a = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!EDITABLE.includes(a.status)) throw forbidden('Only a draft or queried accession can be changed');
    const existing = await linesOf(id, { transaction: t });
    const known = new Set(existing.map((l) => l.id));
    for (const l of lines)
      if (l.id && !known.has(l.id)) throw badRequest('One of the lines does not belong to this accession');
    const keep = new Set(lines.filter((l) => l.id).map((l) => l.id));
    for (const e of existing) if (!keep.has(e.id)) await e.destroy({ transaction: t });
    for (const [i, { id: lineId, ...line }] of lines.entries()) {
      const row = { ...line, accessionId: id, lineNumber: i + 1, status: 'pending' };
      if (lineId) await models.AccessionItem.update(row, { where: { id: lineId, accessionId: id }, transaction: t });
      else await models.AccessionItem.create(row, { transaction: t });
    }
    await audit(
      { action: 'accession.lines_saved', resourceType: 'Accession', resourceId: id, metadata: { lines: lines.length } },
      { transaction: t },
    );
    return linesOf(id, { transaction: t });
  });
}

/**
 * Puts an accession in quarantine (mould, insects, damp) or releases it. A quarantined accession cannot be approved.
 *
 * @param {string} id The accession.
 * @param {{ quarantine: boolean, reason?: string }} input
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function setQuarantine(id, { quarantine, reason }, user) {
  if (quarantine && !reason) throw validationError([{ path: 'reason', message: 'Say why it is quarantined' }]);
  return sequelize.transaction(async (t) => {
    const a = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (['rejected', 'closed'].includes(a.status)) throw conflict(`This accession is ${a.status}`);
    await a.update({ isQuarantined: quarantine, quarantineReason: quarantine ? reason : null }, { transaction: t });
    await audit(
      {
        action: quarantine ? 'accession.quarantined' : 'accession.quarantine_released',
        resourceType: 'Accession',
        resourceId: id,
        reason,
        actor: user,
      },
      { transaction: t },
    );
    return a;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The workflow

/**
 * Takes a workflow step on an accession.
 *
 * - Submitting is refused while information the Senior Archivist needs is missing; the refusal names each piece.
 * - Approving, querying and rejecting are refused to whoever recorded or submitted the accession; querying and
 *   rejecting need a note.
 * - Approving is refused while the accession is quarantined, and records the decision on each line (a line not
 *   decided is accepted); at least one line must be accepted.
 * - Closing is refused while an accepted line has not been made into a record or added to one.
 *
 * @param {string} id The accession.
 * @param {{ action: string, note?: string, decisions?: Array<{ lineId: string, status: string }> }} input
 * @param {object} user The principal.
 * @returns {Promise<object>}
 */
export async function transitionAccession(id, { action, note, decisions = [] }, user) {
  const def = accessionWorkflow.transitions[action];
  if (!def) throw badRequest('Unknown action');
  if (!can(user, def.perm)) throw forbidden();
  if (def.noteRequired && !note?.trim())
    throw validationError([{ path: 'note', message: 'Say what needs putting right, or why' }]);
  let source = null;
  const a = await sequelize.transaction(async (t) => {
    const acc = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    source = await sourceName(acc, t);
    accessionWorkflow.assert(acc.status, action);
    const lines = await linesOf(id, { transaction: t });
    const from = acc.status;
    const changes = { status: accessionWorkflow.next(from, action) };

    if (action === 'submit') {
      const missing = describeMissing(acc, lines);
      if (missing.length)
        throw validationError(
          missing.map((m) => ({ path: m.key, message: `${m.label}: ${m.hint}` })),
          'Complete the accession before submitting it',
        );
      Object.assign(changes, { submittedById: user.id, submittedAt: new Date(), missingInformation: [] });
    }
    if (action === 'recall' && ![acc.createdById, acc.submittedById].includes(user.id))
      throw forbidden('Only whoever recorded or submitted the accession can recall it; query it back instead');
    if (def.decision) {
      if ([acc.createdById, acc.submittedById].includes(user.id))
        throw forbidden('You cannot decide on an accession you recorded or submitted');
      Object.assign(changes, { decidedById: user.id, decidedAt: new Date(), decisionNote: note?.trim() || null });
    }
    if (action === 'approve') {
      if (acc.isQuarantined) throw conflict('Release the accession from quarantine before approving it');
      const chosen = new Map(decisions.map((d) => [d.lineId, d.status]));
      for (const d of decisions)
        if (!lines.some((l) => l.id === d.lineId))
          throw badRequest('One of the lines does not belong to this accession');
      let accepted = 0;
      for (const l of lines) {
        const status = chosen.get(l.id) || (l.status === 'pending' ? 'accepted' : l.status);
        if (status === 'accepted') accepted += 1;
        if (status !== l.status) await l.update({ status }, { transaction: t });
      }
      if (!accepted) throw badRequest('Accept at least one line, or reject the accession instead');
    }
    if (action === 'query' || action === 'recall') {
      for (const l of lines) if (l.status !== 'pending') await l.update({ status: 'pending' }, { transaction: t });
    }
    if (action === 'close') {
      const open = lines.filter((l) => l.status === 'accepted' && !l.itemId).length;
      if (open)
        throw new AppError(
          409,
          'LINES_NOT_ARRANGED',
          `${open} accepted line${open === 1 ? ' has' : 's have'} not been made into records yet`,
        );
      changes.closedAt = new Date();
    }
    await acc.update(changes, { transaction: t });
    await audit(
      {
        action: `accession.${action}`,
        resourceType: 'Accession',
        resourceId: id,
        before: { status: from },
        after: { status: acc.status },
        reason: note,
      },
      { transaction: t },
    );
    return acc;
  });

  const link = `/staff/accessions/${a.id}`;
  if (action === 'submit')
    await notifyPermissionHolders(
      ['accessions.approve'],
      {
        eventType: 'accession.submitted',
        title: `Accession to approve: ${a.number}`,
        body: `${a.title}${source ? `, from ${source}` : ''}`,
        link,
        entityType: 'Accession',
        entityId: a.id,
      },
      { except: user.id },
    );
  if (def.decision) {
    const word = { approve: 'approved', query: 'queried', reject: 'rejected' }[action];
    await notifyUsers([...new Set([a.createdById, a.submittedById].filter((x) => x && x !== user.id))], {
      eventType: 'accession.decided',
      title: `Accession ${a.number} ${word}`,
      body: note?.trim() || a.title,
      link,
      entityType: 'Accession',
      entityId: a.id,
    });
  }
  return a;
}

// ---------------------------------------------------------------------------------------------------------------
// Making records

/**
 * Makes records in the catalogue from accepted lines of an approved accession, all or nothing.
 *
 * Each record is registered in the chosen record group and class, with the line's description as its title, the
 * line's dates, former reference and number of volumes, and where it came from (method, source, date received and the
 * accession). With `numberFrom` the records get archival references numbered on in the class in line order (the
 * first free number when no number is given); otherwise they are left to be numbered while they are described.
 *
 * @param {string} id The accession.
 * @param {{ lineIds: string[], unitId: string, classId?: string, shelfId?: string, itemType: string,
 *   accessLevel?: string, numbered: boolean, numberFrom?: number }} input
 * @param {object} user The principal.
 * @returns {Promise<object[]>} The new records.
 */
export async function makeRecords(id, input, user) {
  return sequelize.transaction(async (t) => {
    const a = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (a.status !== 'approved') throw conflict('Records are made once the accession is approved');
    const source = await sourceName(a, t);
    const lines = await linesOf(id, { transaction: t });
    const chosen = lines.filter((l) => input.lineIds.includes(l.id));
    if (chosen.length !== new Set(input.lineIds).size)
      throw badRequest('One of the lines does not belong to this accession');
    for (const l of chosen) {
      if (l.status !== 'accepted') throw badRequest(`Line ${l.lineNumber} was not accepted`);
      if (l.itemId) throw conflict(`Line ${l.lineNumber} has already been made into a record`);
    }
    let number = null;
    let prefix = null;
    if (input.numbered) {
      if (!input.classId)
        throw validationError([{ path: 'classId', message: 'Choose the class to number the records in' }]);
      const next = await nextArchivalReference(input.classId, { transaction: t });
      prefix = next.prefix;
      number = input.numberFrom ?? next.next;
    }
    const made = [];
    for (const [i, l] of chosen.entries()) {
      const dates = l.dateRange || a.dateRange || null;
      try {
        const item = await registerItem(
          {
            itemType: input.itemType,
            title: l.description,
            dateExpression: dates,
            ...readYears(dates),
            identifier: l.formerReference || null,
            volumes: l.quantity || null,
            remarks: l.condition ? `Condition on arrival: ${l.condition}` : null,
            unitId: input.unitId,
            classId: input.classId || null,
            shelfId: input.shelfId || null,
            archivalReference: number !== null ? `${prefix}${number + i}` : null,
            accessLevel: input.accessLevel || undefined,
            acquisitionMethod: a.method,
            acquiredFrom: source?.slice(0, 255) || null,
            acquisitionDate: a.receivedDate,
            acquisitionNote: `Accession ${a.number}, line ${l.lineNumber}${l.boxNumber ? `, box ${l.boxNumber}` : ''}`,
            rightsStatement: a.rightsStatement,
            accessionId: a.id,
            copiesAllowed: true,
            needsDigitisation: false,
          },
          user,
          { transaction: t, event: { note: `From accession ${a.number}, line ${l.lineNumber}` } },
        );
        await l.update({ itemId: item.id }, { transaction: t });
        made.push(item);
      } catch (err) {
        if (err instanceof AppError) err.message = `Line ${l.lineNumber}: ${err.message}`;
        throw err;
      }
    }
    await audit(
      {
        action: 'accession.records_made',
        resourceType: 'Accession',
        resourceId: id,
        after: { records: made.map((m) => m.archivalReference || m.referenceCode) },
      },
      { transaction: t },
    );
    return made;
  });
}

/**
 * Records that an accepted line was added to a record already in the catalogue (for example more papers for an
 * existing file), or clears that link.
 *
 * @param {string} id The accession.
 * @param {string} lineId The line.
 * @param {string|null} itemId The record, or null to clear the link.
 * @returns {Promise<object>} The line.
 */
export async function linkLine(id, lineId, itemId) {
  return sequelize.transaction(async (t) => {
    const a = await load(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (a.status !== 'approved') throw conflict('Lines are linked to records once the accession is approved');
    const line = await models.AccessionItem.findOne({ where: { id: lineId, accessionId: id }, transaction: t });
    if (!line) throw notFound('Line');
    if (line.status !== 'accepted') throw badRequest('Only an accepted line can be linked to a record');
    if (itemId) {
      const item = await models.Item.findByPk(itemId, { attributes: ['id', 'accessionId', 'status'], transaction: t });
      if (!item) throw notFound('Record');
      if (item.accessionId === a.id && line.itemId !== item.id) {
        const made = await models.AccessionItem.findOne({
          where: { itemId: item.id, accessionId: id },
          transaction: t,
        });
        if (made && made.id !== line.id) throw conflict(`That record was made from line ${made.lineNumber}`);
      }
    } else if (line.itemId) {
      const item = await models.Item.findByPk(line.itemId, { attributes: ['id', 'accessionId'], transaction: t });
      if (item?.accessionId === a.id)
        throw conflict('This line was made into its own record; withdraw or discard the record instead');
    }
    const before = line.itemId;
    await line.update({ itemId }, { transaction: t });
    await audit(
      {
        action: itemId ? 'accession.line_linked' : 'accession.line_unlinked',
        resourceType: 'Accession',
        resourceId: id,
        before: { lineNumber: line.lineNumber, itemId: before },
        after: { lineNumber: line.lineNumber, itemId },
      },
      { transaction: t },
    );
    return line;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Supporting documents

/**
 * Checks, scans for malware and keeps supporting documents. An infected file is refused, and so is any file while the
 * scanner cannot be reached; temporary files are removed by the route.
 *
 * @param {string} id The accession.
 * @param {object[]} files Temporary files from Multer.
 * @param {string|null} documentType What kind of document they are.
 * @param {object} user The principal.
 * @returns {Promise<object[]>} The documents, without their storage keys.
 */
export async function addDocuments(id, files, documentType, user) {
  const a = await load(id);
  if (a.status === 'rejected') throw conflict('This accession was rejected');
  const checked = [];
  for (const f of files) {
    const { mediaType } = await detectType(f.path);
    if (!mediaType || !DOCUMENT_MEDIA.includes(mediaType))
      throw badRequest(`"${f.originalname}" is not an accepted document. Use PDF, JPEG, PNG, TIFF, DOCX or XLSX.`);
    const scan = await scanFile(f.path);
    if (scan.status === 'infected') throw badRequest(`"${f.originalname}" failed the malware scan`);
    if (scan.status === 'error') throw badRequest('The malware scanner could not be reached. Try again shortly.');
    checked.push({ f, mediaType, malwareStatus: scan.status === 'clean' ? 'clean' : 'skipped' });
  }
  const saved = [];
  for (const { f, mediaType, malwareStatus } of checked) {
    const storageKey = buildKey('accessions', f.originalname);
    const sha256 = await sha256File(f.path);
    await storage.put(storageKey, fs.createReadStream(f.path), { contentType: mediaType });
    const doc = await sequelize.transaction(async (t) => {
      const d = await models.AccessionDocument.create(
        {
          accessionId: id,
          documentType: documentType || null,
          originalFilename: f.originalname.slice(0, 500),
          mediaType,
          sizeBytes: f.size,
          sha256,
          storageKey,
          malwareStatus,
          uploadedById: user.id,
        },
        { transaction: t },
      );
      await audit(
        {
          action: 'accession.document_added',
          resourceType: 'Accession',
          resourceId: id,
          after: { documentId: d.id, filename: d.originalFilename, sha256 },
        },
        { transaction: t },
      );
      return d;
    });
    const plain = doc.toJSON();
    delete plain.storageKey;
    saved.push(plain);
  }
  return saved;
}

/**
 * A supporting document of an accession, with its storage key, for sending.
 *
 * @param {string} id The accession.
 * @param {string} docId The document.
 * @returns {Promise<object>}
 */
export async function getDocument(id, docId) {
  const doc = await models.AccessionDocument.findOne({ where: { id: docId, accessionId: id } });
  if (!doc) throw notFound('Document');
  return doc;
}

/**
 * Removes a supporting document from a draft or queried accession.
 *
 * @param {string} id The accession.
 * @param {string} docId The document.
 * @returns {Promise<void>}
 */
export async function removeDocument(id, docId) {
  const a = await load(id);
  if (!EDITABLE.includes(a.status))
    throw forbidden('Documents can only be removed while the accession is a draft or queried');
  const doc = await getDocument(id, docId);
  await sequelize.transaction(async (t) => {
    await doc.destroy({ transaction: t });
    await audit(
      {
        action: 'accession.document_removed',
        resourceType: 'Accession',
        resourceId: id,
        before: { documentId: doc.id, filename: doc.originalFilename },
      },
      { transaction: t },
    );
  });
  await storage.remove(doc.storageKey).catch(() => {});
}

// ---------------------------------------------------------------------------------------------------------------
// The acknowledgement

/**
 * What the printed acknowledgement shows: the accession, its source and the lines taken into custody (and those
 * refused). Only for an approved or closed accession. The first printing is dated on the accession; each printing is
 * audited.
 *
 * @param {string} id The accession.
 * @returns {Promise<object>}
 */
export async function receipt(id) {
  const a = await models.Accession.findByPk(id, {
    include: [
      { ...bodyInclude, attributes: ['id', 'name', 'address'] },
      unitInclude,
      ...users('receivedBy', 'decidedBy'),
    ],
  });
  if (!a) throw notFound('Accession');
  if (!['approved', 'closed'].includes(a.status))
    throw conflict('The acknowledgement is printed once the accession is approved');
  if (!a.receiptIssuedAt) await a.update({ receiptIssuedAt: new Date() });
  await audit({ action: 'accession.receipt_printed', resourceType: 'Accession', resourceId: id });
  const lines = await linesOf(id);
  return { ...a.toJSON(), lines: lines.filter((l) => l.status !== 'pending') };
}
