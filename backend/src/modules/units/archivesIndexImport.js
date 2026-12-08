/**
 * Reading a handwritten Archives Index (a Word document laid out as the one the Archives Index download produces)
 * into entries that can be registered as items.
 *
 * The document has one table per unit, with the columns Ref. No, Former Ref. No., Title, Year and Remarks. The Ref.
 * No cell is filled only on the first row of each box ("GPL/A/1/1" and "BAA 1 - 25" on two lines); the rows below
 * belong to the same box until the next one. Each row becomes an entry:
 *
 * - shelf: the box, the first line of the last filled Ref. No cell;
 * - identifier: the former reference, tidied of stray spaces and trailing commas but otherwise as written;
 * - title: the title as written;
 * - dateExpression: the year as written, with yearStart and yearEnd read from it when it holds four-digit years
 *   ("1964", "1964-65", "1964/1965", "1985 - 1992");
 * - remarks: the remarks as written. "Closed" files are for staff only.
 *
 * Rows with no title are skipped.
 *
 * @author Kwasi Adabo Boakye
 */

import { unzipEntry } from '../../utils/zip.js';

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
 * @param {string} text The year column.
 * @returns {{ yearStart: number|null, yearEnd: number|null }}
 */
export function readYears(text) {
  const m = /^(\d{4})(?:\s*[-–/]\s*(\d{2}|\d{4}))?$/.exec(text.trim());
  if (!m) return { yearStart: null, yearEnd: null };
  const start = Number(m[1]);
  let end = m[2] ? Number(m[2].length === 2 ? `${m[1].slice(0, 2)}${m[2]}` : m[2]) : null;
  if (end !== null && (end < start || end > new Date().getFullYear())) end = null;
  return { yearStart: start, yearEnd: end !== null && end !== start ? end : null };
}

/**
 * Tidies a former reference number: no spaces around slashes, no trailing commas.
 *
 * @param {string} text As written.
 * @returns {string}
 */
export const tidyReference = (text) =>
  text
    .replace(/\s*\/\s*/g, '/')
    .replace(/[,;.\s]+$/, '')
    .trim();

/**
 * Reads the sections of an Archives Index: each table with the heading above it.
 *
 * @param {Buffer} docx The Word document.
 * @returns {Array<{ heading: string, entries: Array<{ row: number, shelf: string|null, identifier: string|null,
 *   title: string, dateExpression: string|null, yearStart: number|null, yearEnd: number|null, remarks: string|null }>,
 *   skipped: number }>}
 * @throws {Error} When the file is not a Word document.
 */
export function readArchivesIndex(docx) {
  const part = unzipEntry(docx, 'word/document.xml');
  if (!part) throw new Error('This is not a Word document (word/document.xml is missing)');
  const xml = part.toString('utf8');
  const sections = [];
  let heading = '';
  const blocks = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g) || [];
  for (const block of blocks) {
    if (!block.startsWith('<w:tbl>')) {
      const text = paragraphs(block)[0];
      if (text) heading = text;
      continue;
    }
    const entries = [];
    let skipped = 0;
    let shelf = null;
    const rows = block.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || [];
    rows.slice(1).forEach((rowXml, i) => {
      const cells = (rowXml.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map(paragraphs);
      const [ref = [], former = [], title = [], year = [], remarks = []] = cells;
      if (ref[0]) shelf = ref[0];
      const titleText = title.join(' ');
      if (!titleText) {
        skipped += 1;
        return;
      }
      const dateExpression = year.join(' ') || null;
      entries.push({
        row: i + 1,
        shelf,
        identifier: tidyReference(former.join(' ')) || null,
        title: titleText,
        dateExpression,
        ...readYears(dateExpression || ''),
        remarks: remarks.join(' ') || null,
      });
    });
    sections.push({ heading, entries, skipped });
  }
  return sections;
}
