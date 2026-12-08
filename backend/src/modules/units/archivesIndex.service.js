/**
 * The Archives Index: a Word document listing the library's holdings unit by unit, laid out like the index the
 * Manhyia Archives keeps by hand.
 *
 * - A title with the library's name, "ARCHIVES INDEX" and the year.
 * - For each unit, a heading with the unit's name in capitals (the first under the title, each other on a new page),
 *   then a table with the columns Ref. No,
 *   Former Ref. No., Title, Year and Remarks. The header row repeats on every page.
 * - Items are listed shelf by shelf (box by box). The Ref. No cell of the first item on each shelf gives the shelf
 *   and the unit's numbers on it, such as "GPL/A/1/1" and "BAA 1 - 25"; the cell stays empty for the other items on
 *   that shelf, as in the handwritten index. The numbers are those ending the first and last items' former
 *   references (BAA/RLAA/1 to BAA/RLAA/25); when either has none, or they follow different schemes,
 * the shelf shows no range. Within a shelf, items
 *   are listed in the order they were registered, so an imported index keeps its order and new items follow.
 *
 * What each column holds:
 * - Ref. No: the shelf, from the list of shelves, and the range of numbers on it.
 * - Former Ref. No.: the item's identifier (a number printed on it, such as BAA/RLAA/1), or else its call number.
 * - Title and Year: the catalogue title, and the date as written or else the years.
 * - Remarks: the item's MARMS reference code, so it can be found in the system, and whether it is fragile, in poor
 *   condition or for staff only.
 *
 * Withdrawn items are left out. Units appear in alphabetical order: every unit in use, and retired units that still
 * hold items. When the whole index is produced, items not yet given a unit follow in a last section.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models } from '../../database/models/index.js';
import { getSetting } from '../../services/settings.service.js';
import { notFound } from '../../utils/errors.js';
import { zip } from '../../utils/zip.js';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// Letter paper with one-inch margins, as the handwritten index: 9360 twips of text width.
const COLUMNS = [
  ['Ref.  No', 1500],
  ['Former Ref. No.', 1900],
  ['Title', 3060],
  ['Year', 1100],
  ['Remarks', 1800],
];

/**
 * Escapes text for an XML text node or attribute, dropping characters XML cannot hold.
 *
 * @param {*} value The text.
 * @returns {string}
 */
const esc = (value) =>
  String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * A run of text.
 *
 * @param {string} text The text.
 * @param {{ bold?: boolean, size?: number }} [style] Bold, and the size in half-points.
 * @returns {string} WordprocessingML.
 */
function run(text, { bold = false, size } = {}) {
  const rPr = `${bold ? '<w:b/><w:bCs/>' : ''}${size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''}`;
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

/**
 * A paragraph.
 *
 * @param {string} [text=''] The text.
 * @param {{ bold?: boolean, size?: number, center?: boolean, pageBreakBefore?: boolean, before?: number,
 *   after?: number, keepNext?: boolean }} [style] Formatting; spacing in twips.
 * @returns {string} WordprocessingML.
 */
function para(text = '', style = {}) {
  const { center, pageBreakBefore, before, after, keepNext } = style;
  const spacing =
    before !== undefined || after !== undefined
      ? `<w:spacing${before !== undefined ? ` w:before="${before}"` : ''}${after !== undefined ? ` w:after="${after}"` : ''}/>`
      : '';
  const pPr = `${keepNext ? '<w:keepNext/>' : ''}${pageBreakBefore ? '<w:pageBreakBefore/>' : ''}${spacing}${center ? '<w:jc w:val="center"/>' : ''}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${text ? run(text, style) : ''}</w:p>`;
}

/**
 * A table cell holding one or more lines.
 *
 * @param {string[]} lines The lines; empty for an empty cell.
 * @param {number} width Width in twips.
 * @param {{ bold?: boolean, size?: number }} [style] Text formatting.
 * @returns {string} WordprocessingML.
 */
function cell(lines, width, style) {
  const paras = (lines.length ? lines : ['']).map((l) => para(l, style)).join('');
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paras}</w:tc>`;
}

/**
 * A table row.
 *
 * @param {string[][]} cells The lines of each cell, in column order.
 * @param {{ header?: boolean }} [options] Whether this is the header row repeated on every page.
 * @returns {string} WordprocessingML.
 */
function row(cells, { header = false } = {}) {
  const style = header ? { bold: true, size: 32 } : undefined;
  return `<w:tr><w:trPr><w:cantSplit/>${header ? '<w:tblHeader/>' : ''}</w:trPr>${cells
    .map((lines, i) => cell(lines, COLUMNS[i][1], style))
    .join('')}</w:tr>`;
}

/**
 * A table of index entries under the header row.
 *
 * @param {string[][][]} rows Rows of cells of lines.
 * @returns {string} WordprocessingML.
 */
function table(rows) {
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const total = COLUMNS.reduce((n, [, w]) => n + w, 0);
  return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders>${[
    'top',
    'left',
    'bottom',
    'right',
    'insideH',
    'insideV',
  ]
    .map(border)
    .join(
      '',
    )}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${COLUMNS.map(
    ([, w]) => `<w:gridCol w:w="${w}"/>`,
  ).join('')}</w:tblGrid>${row(
    COLUMNS.map(([h]) => [h]),
    { header: true },
  )}${rows.map((r) => row(r)).join('')}</w:tbl>`;
}

/**
 * The year column: the date as written, or else the years.
 *
 * @param {object} item The item.
 * @returns {string}
 */
function yearOf(item) {
  if (item.dateExpression) return item.dateExpression;
  if (item.yearStart && item.yearEnd && item.yearEnd !== item.yearStart) return `${item.yearStart}-${item.yearEnd}`;
  return item.yearStart ? String(item.yearStart) : '';
}

/**
 * The remarks column: the MARMS reference code and any handling notes.
 *
 * @param {object} item The item.
 * @returns {string[]} Lines.
 */
function remarksOf(item) {
  const notes = [];
  if (item.condition === 'fragile') notes.push('Fragile');
  if (item.condition === 'poor') notes.push('Poor condition');
  if (item.accessLevel === 'staff_only') notes.push('Staff only');
  return [item.referenceCode, ...(notes.length ? [notes.join(', ')] : [])];
}

/**
 * Puts a unit's items in shelf order and turns them into table rows.
 *
 * @param {object[]} items The unit's items, with their shelf.
 * @param {string} [code] The unit's code, used in the shelf's number range.
 * @returns {string[][][]} Rows.
 */
export function indexRows(items, code) {
  const sorted = [...items].sort(
    (a, b) =>
      (a.shelf ? 0 : 1) - (b.shelf ? 0 : 1) ||
      collator.compare(a.shelf?.name ?? '', b.shelf?.name ?? '') ||
      collator.compare(a.referenceCode, b.referenceCode),
  );
  // The items on each shelf, in order.
  const shelves = new Map();
  for (const item of sorted) {
    const key = item.shelfId ?? '';
    if (!shelves.has(key)) shelves.set(key, []);
    shelves.get(key).push({ item });
  }
  /**
   * The range of numbers on a shelf: from the number ending the first item's former reference (such as BAA/RLAA/1 or
   * BAA/RLAA/488A) to that of the last, as in the handwritten index. Empty when either has no such number, or when
   * the two follow different numbering schemes (BAA/AS/9 and MA/1/18, say).
   *
   * @param {Array<{ item: object }>} list The shelf's items, in order.
   * @returns {string}
   */
  const span = (list) => {
    const split = ({ item }) => {
      const m = /^(.*?)(\d+\s*[A-Z]?)\W*$/i.exec(item.identifier || item.callNumber || '');
      return m && { stem: m[1].replace(/\s/g, ''), number: m[2].replace(/\s/g, '') };
    };
    const [first, last] = [split(list[0]), split(list.at(-1))];
    if (!first || !last || first.stem !== last.stem) return '';
    return first.number === last.number ? first.number : `${first.number} - ${last.number}`;
  };
  return sorted.map((item) => {
    const list = shelves.get(item.shelfId ?? '');
    let ref = [];
    if (list[0].item === item) {
      const range = span(list);
      ref = [item.shelf?.name ?? 'Not shelved', ...(range ? [code ? `${code}  ${range}` : range] : [])];
    }
    return [ref, [item.identifier || item.callNumber || ''], [item.title], [yearOf(item)], remarksOf(item)];
  });
}

/**
 * Loads the units and items for the index.
 *
 * @param {string} [unitId] Only this unit.
 * @returns {Promise<Array<{ name: string, code?: string, items: object[] }>>} Sections in order.
 * @throws {AppError} 404 when the unit does not exist.
 */
async function loadSections(unitId) {
  const units = unitId ? [await models.Unit.findByPk(unitId)] : await models.Unit.findAll({ order: [['name', 'ASC']] });
  if (unitId && !units[0]) throw notFound('Unit');
  const items = await models.Item.findAll({
    where: {
      status: { [Op.ne]: 'withdrawn' },
      ...(unitId ? { unitId } : {}),
    },
    attributes: [
      'id',
      'referenceCode',
      'title',
      'identifier',
      'callNumber',
      'dateExpression',
      'yearStart',
      'yearEnd',
      'condition',
      'accessLevel',
      'shelfId',
      'unitId',
    ],
    include: [{ model: models.Shelf, as: 'shelf', attributes: ['id', 'name'] }],
  });
  const byUnit = new Map();
  for (const item of items) {
    const key = item.unitId ?? '';
    if (!byUnit.has(key)) byUnit.set(key, []);
    byUnit.get(key).push(item);
  }
  const sections = units
    .filter((u) => u.active || byUnit.has(u.id) || unitId)
    .sort((a, b) => collator.compare(a.name, b.name))
    .map((u) => ({ name: u.name, code: u.code, items: byUnit.get(u.id) ?? [] }));
  if (!unitId && byUnit.has('')) sections.push({ name: 'Not yet assigned to a unit', items: byUnit.get('') });
  return sections;
}

/**
 * Builds the body of the document.
 *
 * @param {object} options
 * @param {string} options.library The library's name.
 * @param {number} options.year The year on the cover.
 * @param {Array<{ name: string, code?: string, items: object[] }>} options.sections The units.
 * @returns {string} The document.xml part.
 */
export function documentXml({ library, year, sections }) {
  const body = [
    para(library.toUpperCase(), { bold: true, size: 72, center: true }),
    para('ARCHIVES INDEX', { bold: true, size: 72, center: true }),
    para(String(year), { bold: true, size: 56, center: true }),
  ];
  if (!sections.length) body.push(para('No units have been set up yet.', { center: true, before: 1200, size: 28 }));
  // As in the handwritten index, the first unit starts under the title; each of the others on a new page.
  for (const [i, s] of sections.entries()) {
    if (i === 0) body.push(para('', { size: 40 }));
    body.push(
      para(s.name.toUpperCase(), {
        bold: true,
        size: 40,
        center: true,
        pageBreakBefore: i > 0,
        after: 240,
        keepNext: true,
      }),
    );
    body.push(
      s.items.length
        ? table(indexRows(s.items, s.code))
        : para('No items have been recorded in this unit yet.', { center: true }),
    );
  }
  const sectPr =
    '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="12240" w:h="15840"/>' +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>' +
    '</w:sectPr>';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<w:body>${body.join('')}${sectPr}</w:body></w:document>`
  );
}

/**
 * Footer with the title and page number, on every page.
 *
 * @param {string} title Text before the page number.
 * @returns {string} The footer part.
 */
const footerXml = (title) =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run(`${title} · Page `, { size: 18 })}` +
  '<w:fldSimple w:instr=" PAGE "><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>';

// Times New Roman throughout, no space after paragraphs (as in the handwritten index).
const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" ' +
  'w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/>' +
  '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
  '</w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '</w:styles>';

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  '</Types>';

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '</Relationships>';

const DOCUMENT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
  '</Relationships>';

/**
 * Document properties: title and creation time.
 *
 * @param {string} title The title.
 * @param {Date} now Creation time.
 * @returns {string} The core.xml part.
 */
const coreXml = (title, now) =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
  `<dc:title>${esc(title)}</dc:title><dc:creator>MARMS</dc:creator>` +
  `<dcterms:created xsi:type="dcterms:W3CDTF">${now.toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created>` +
  '</cp:coreProperties>';

/**
 * Produces the Archives Index as a Word document.
 *
 * @param {{ unitId?: string }} [options] Produce the index of one unit only.
 * @returns {Promise<{ buffer: Buffer, filename: string, units: number, items: number }>}
 * @throws {AppError} 404 when the unit does not exist.
 */
export async function archivesIndexDocx({ unitId } = {}) {
  const now = new Date();
  const year = now.getFullYear();
  const library = String((await getSetting('institution.name')) || 'Manhyia Archives');
  const sections = await loadSections(unitId);
  const title = `${library} Archives Index ${year}`;
  const buffer = zip(
    [
      { name: '[Content_Types].xml', data: CONTENT_TYPES },
      { name: '_rels/.rels', data: ROOT_RELS },
      { name: 'word/document.xml', data: documentXml({ library, year, sections }) },
      { name: 'word/_rels/document.xml.rels', data: DOCUMENT_RELS },
      { name: 'word/styles.xml', data: STYLES },
      { name: 'word/footer1.xml', data: footerXml(title) },
      { name: 'docProps/core.xml', data: coreXml(title, now) },
    ],
    now,
  );
  const slug = unitId && sections[0]?.code ? `-${sections[0].code}` : '';
  return {
    buffer,
    filename: `archives-index${slug}-${year}.docx`,
    units: sections.filter((s) => s.code).length,
    items: sections.reduce((n, s) => n + s.items.length, 0),
  };
}
