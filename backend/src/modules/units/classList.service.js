/**
 * The Class List: the archive's finding aid, as a Word document laid out like the class lists the Manhyia Archives
 * publish ("RECORD GROUP NO. 21 … CODE MAG 21").
 *
 * - A title page heading with the archive's name, "CLASS LIST" and the date it was produced.
 * - For each record group, on a new page: its code and name, and its description.
 * - For each class in the group, in reference order (MAG 1/2 before MAG 1/10, MAG 2/2/1 after MAG 2/2): a heading
 *   with the class reference, title and covering dates, then a table with the columns Reference, Title, Vols, Date,
 *   Remarks and Access. Records not yet placed in a class follow at the end of their group.
 * - Records are listed in reference order.
 *
 * Remarks carry the record's remarks and its former reference. Access says whether the record is open, closed (and
 * until when), restricted or for staff only. Withdrawn records are left out. The staff version also lists records
 * still being described ("Not yet released" in Remarks); the public version lists only released records that are
 * not for staff only.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models } from '../../database/models/index.js';
import { getSetting } from '../../services/settings.service.js';
import { notFound } from '../../utils/errors.js';
import { docx, para, table } from '../../utils/docx.js';
import { effectiveAccess } from '../items/access.js';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// A4 portrait with 2 cm margins: 9638 twips of text width.
export const CLASS_LIST_COLUMNS = [
  ['Reference', 1700],
  ['Title', 3900],
  ['Vols', 600],
  ['Date', 1150],
  ['Remarks', 1400],
  ['Access', 888],
];

/**
 * Sorts class codes as people read them: 2 before 10, and 2/1 just after 2.
 *
 * @param {string} a A class code.
 * @param {string} b Another.
 * @returns {number}
 */
export function compareCodes(a, b) {
  const x = String(a).split('/');
  const y = String(b).split('/');
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const c = collator.compare(x[i], y[i]);
    if (c) return c;
  }
  return 0;
}

/**
 * The date column: the date as written, or else the years.
 *
 * @param {object} item The record.
 * @returns {string}
 */
function dateOf(item) {
  if (item.dateExpression) return item.dateExpression;
  if (item.yearStart && item.yearEnd && item.yearEnd !== item.yearStart) return `${item.yearStart}-${item.yearEnd}`;
  return item.yearStart ? String(item.yearStart) : '';
}

/**
 * The access column.
 *
 * @param {object} item The record.
 * @param {Date} now Today.
 * @returns {string}
 */
function accessOf(item, now) {
  const access = effectiveAccess(item, now);
  if (access === 'closed') return item.closedUntil ? `Closed until ${String(item.closedUntil).slice(0, 4)}` : 'Closed';
  return { open: 'Open', restricted: 'Restricted', staff_only: 'Staff only' }[access] || access;
}

/**
 * One table row for a record.
 *
 * @param {object} item The record.
 * @param {Date} now Today.
 * @returns {string[][]} Cells of lines.
 */
export function classListRow(item, now = new Date()) {
  const remarks = [
    item.remarks,
    item.identifier && `Former ref. ${item.identifier}`,
    item.status !== 'published' && 'Not yet released',
  ].filter(Boolean);
  return [
    [item.archivalReference || item.referenceCode],
    [item.title],
    [item.volumes ? String(item.volumes) : ''],
    [dateOf(item)],
    remarks,
    [accessOf(item, now)],
  ];
}

/**
 * Loads the record groups, their classes and records.
 *
 * @param {{ unitId?: string, publicOnly?: boolean }} options One group only; released public records only.
 * @returns {Promise<Array<{ unit: object|null, classes: Array<{ cls: object|null, items: object[] }> }>>}
 * @throws {AppError} 404 when the record group does not exist.
 */
async function loadGroups({ unitId, publicOnly }) {
  const units = unitId ? [await models.Unit.findByPk(unitId)] : await models.Unit.findAll();
  if (unitId && !units[0]) throw notFound('Record group');
  const [classes, items] = await Promise.all([
    models.RecordClass.findAll({ where: unitId ? { unitId } : {} }),
    models.Item.findAll({
      where: {
        status: publicOnly ? 'published' : { [Op.ne]: 'withdrawn' },
        ...(publicOnly && { accessLevel: { [Op.ne]: 'staff_only' } }),
        ...(unitId && { unitId }),
      },
      attributes: [
        'id',
        'referenceCode',
        'archivalReference',
        'title',
        'identifier',
        'volumes',
        'remarks',
        'dateExpression',
        'yearStart',
        'yearEnd',
        'accessLevel',
        'closedUntil',
        'status',
        'unitId',
        'classId',
      ],
    }),
  ]);
  const byRef = (a, b) =>
    collator.compare(a.archivalReference || `~${a.referenceCode}`, b.archivalReference || `~${b.referenceCode}`);
  const groups = units
    .filter((u) => u.active || items.some((i) => i.unitId === u.id) || unitId)
    .sort((a, b) => compareCodes(a.code, b.code))
    .map((unit) => {
      const own = items.filter((i) => i.unitId === unit.id);
      const sections = classes
        .filter((c) => c.unitId === unit.id)
        .sort((a, b) => compareCodes(a.code, b.code))
        .map((cls) => ({ cls, items: own.filter((i) => i.classId === cls.id).sort(byRef) }))
        .filter((s) => s.cls.active || s.items.length);
      const unclassed = own.filter((i) => !i.classId).sort(byRef);
      if (unclassed.length) sections.push({ cls: null, items: unclassed });
      return { unit, classes: sections };
    });
  if (!unitId) {
    const ungrouped = items.filter((i) => !i.unitId).sort(byRef);
    if (ungrouped.length) groups.push({ unit: null, classes: [{ cls: null, items: ungrouped }] });
  }
  return groups;
}

/**
 * Builds the blocks of the class list.
 *
 * @param {object} options
 * @param {string} options.archive The archive's name.
 * @param {Date} options.now Date the list is produced.
 * @param {Array} options.groups From `loadGroups`.
 * @returns {string[]} Paragraphs and tables.
 */
export function classListBlocks({ archive, now, groups }) {
  const date = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const blocks = [
    para(archive.toUpperCase(), { bold: true, size: 44, center: true }),
    para('CLASS LIST', { bold: true, size: 36, center: true, before: 120 }),
    para(`As at ${date}`, { center: true, size: 22, before: 60, after: 240 }),
  ];
  if (!groups.length) blocks.push(para('No record groups have been set up yet.', { center: true }));
  groups.forEach(({ unit, classes }, i) => {
    blocks.push(
      para(unit ? `RECORD GROUP ${unit.code}` : 'RECORDS NOT YET PLACED IN A RECORD GROUP', {
        bold: true,
        size: 28,
        center: true,
        pageBreakBefore: i > 0,
        keepNext: true,
      }),
    );
    if (unit) blocks.push(para(unit.name.toUpperCase(), { bold: true, size: 24, center: true, keepNext: true }));
    if (unit?.description) blocks.push(para(unit.description, { italic: true, center: true, keepNext: true }));
    if (!classes.length) blocks.push(para('No classes or records yet.', { center: true, before: 120 }));
    for (const { cls, items } of classes) {
      const heading = cls
        ? `${unit.code}/${cls.code}  ${cls.title}${cls.dateRange ? `, ${cls.dateRange}` : ''}`
        : 'Not yet placed in a class';
      blocks.push(para(heading, { bold: true, size: 22, before: 240, after: 80, keepNext: true }));
      blocks.push(
        items.length
          ? table(
              CLASS_LIST_COLUMNS,
              items.map((it) => classListRow(it, now)),
            )
          : para('No records listed yet.', { italic: true }),
      );
    }
  });
  return blocks;
}

/**
 * Produces the Class List as a Word document.
 *
 * @param {{ unitId?: string, publicOnly?: boolean }} [options] One record group only; released public records only.
 * @returns {Promise<{ buffer: Buffer, filename: string, groups: number, items: number }>}
 * @throws {AppError} 404 when the record group does not exist.
 */
export async function classListDocx({ unitId, publicOnly = false } = {}) {
  const now = new Date();
  const archive = String((await getSetting('institution.name')) || 'Manhyia Archives');
  const groups = await loadGroups({ unitId, publicOnly });
  const buffer = docx({ title: `${archive} Class List`, blocks: classListBlocks({ archive, now, groups }), now });
  const slug = unitId && groups[0]?.unit ? `-${groups[0].unit.code.replace(/[^A-Za-z0-9]+/g, '')}` : '';
  return {
    buffer,
    filename: `class-list${slug}-${now.toISOString().slice(0, 10)}.docx`,
    groups: groups.filter((g) => g.unit).length,
    items: groups.reduce((n, g) => n + g.classes.reduce((m, c) => m + c.items.length, 0), 0),
  };
}
