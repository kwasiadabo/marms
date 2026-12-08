/**
 * Reading a class list (a Word document laid out like the Class List MARMS produces, or like the class lists the
 * Manhyia Archives keep) into records that can be registered.
 *
 * Every table whose header row names at least a reference and a title column is read. Columns are found by their
 * header: "Reference" (or "Ref", "Ref. No", "Code"), "Title", "Vols" (or "Volumes"), "Date" (or "Year", "Period")
 * and "Remarks". Each row's reference, such as "MAG 1/6/23", is matched to a record group by its longest known code
 * ("MAG 1"), and to a class by the part between the group's code and the last number ("6"). The date as written is
 * kept, and the years are read from it where it holds four-digit years ("1946", "1935-45", "1950-53").
 *
 * @author Kwasi Adabo Boakye
 */

import { unzipEntry } from '../../utils/zip.js';
import { normaliseReference } from '../items/access.js';

/**
 * Turns XML character references back into text.
 *
 * @param {string} s Text from the XML.
 * @returns {string}
 */
const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

/**
 * The text of each paragraph in a piece of WordprocessingML, tabs and breaks as spaces.
 *
 * @param {string} xml The XML.
 * @returns {string[]} Non-empty paragraphs, trimmed, with runs of spaces collapsed.
 */
function paragraphs(xml) {
  return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [])
    .map((p) =>
      unescapeXml(
        (p.match(/<w:t[^>]*>[^<]*<\/w:t>|<w:tab\/>|<w:br\/>/g) || [])
          .map((r) => (r.startsWith('<w:t') ? r.replace(/<[^>]+>/g, '') : ' '))
          .join(''),
      )
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}

/**
 * Reads the years out of a date as written.
 *
 * @param {string} text The date column.
 * @returns {{ yearStart: number|null, yearEnd: number|null }}
 */
export function readYears(text) {
  const m = /^(?:c\.\s*)?(\d{4})(?:\s*[-–/]\s*(\d{2}|\d{4}))?$/.exec(String(text || '').trim());
  if (!m) return { yearStart: null, yearEnd: null };
  const start = Number(m[1]);
  let end = m[2] ? Number(m[2].length === 2 ? `${m[1].slice(0, 2)}${m[2]}` : m[2]) : null;
  if (end !== null && (end < start || end > new Date().getFullYear())) end = null;
  return { yearStart: start, yearEnd: end !== null && end !== start ? end : null };
}

const HEADERS = {
  reference: /^(reference|ref\.?( ?no\.?)?|code)$/i,
  title: /^title$/i,
  volumes: /^(vols?\.?|volumes)$/i,
  date: /^(date|dates|year|period)$/i,
  remarks: /^remarks?$/i,
};

/**
 * Finds which column holds what from a header row.
 *
 * @param {string[]} header Header cells.
 * @returns {Record<string, number>|null} Column index by field, or null when there is no reference and title.
 */
function columnsOf(header) {
  const cols = {};
  header.forEach((h, i) => {
    for (const [field, re] of Object.entries(HEADERS))
      if (cols[field] === undefined && re.test(h.trim())) cols[field] = i;
  });
  return cols.reference !== undefined && cols.title !== undefined ? cols : null;
}

/**
 * Reads the rows of every class-list table in a Word document.
 *
 * @param {Buffer} file The .docx file.
 * @returns {Array<{ row: number, reference: string, title: string, volumes: number|null, dateExpression: string|null,
 *   yearStart: number|null, yearEnd: number|null, remarks: string|null }>}
 * @throws {Error} When the file is not a Word document.
 */
export function readClassList(file) {
  const part = unzipEntry(file, 'word/document.xml');
  if (!part) throw new Error('This is not a Word document (word/document.xml is missing)');
  const out = [];
  let n = 0;
  for (const tbl of part.toString('utf8').match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) || []) {
    const rows = (tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((r) =>
      (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((c) => paragraphs(c)),
    );
    if (!rows.length) continue;
    const cols = columnsOf(rows[0].map((c) => c.join(' ')));
    if (!cols) continue;
    for (const cells of rows.slice(1)) {
      n += 1;
      const get = (field) => (cols[field] === undefined ? '' : (cells[cols[field]] || []).join(' ').trim());
      const reference = normaliseReference(get('reference'));
      const title = get('title');
      if (!reference || !title) continue;
      const date = get('date');
      const volumes = Number.parseInt(get('volumes'), 10);
      out.push({
        row: n,
        reference,
        title,
        volumes: Number.isFinite(volumes) ? volumes : null,
        dateExpression: date || null,
        ...readYears(date),
        remarks: get('remarks') || null,
      });
    }
  }
  return out;
}

/**
 * Places a reference in the arrangement: the record group whose code it starts with (the longest such code), and
 * the class code between the group's code and the last part.
 *
 * @param {string} reference Such as "MAG 1/6/23".
 * @param {string[]} groupCodes Codes of the record groups, such as "MAG 1", "MAG 10/3".
 * @returns {{ groupCode: string, classCode: string|null }|null} Null when no group matches.
 */
export function placeReference(reference, groupCodes) {
  const group = [...groupCodes]
    .sort((a, b) => b.length - a.length)
    .find((code) => reference === code || reference.startsWith(`${code}/`));
  if (!group) return null;
  const parts = reference
    .slice(group.length + 1)
    .split('/')
    .filter(Boolean);
  return { groupCode: group, classCode: parts.length > 1 ? parts.slice(0, -1).join('/') : null };
}
