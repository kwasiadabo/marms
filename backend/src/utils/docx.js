/**
 * A small writer for Word documents (.docx): paragraphs, headings and ruled tables, packaged with Node's own zlib.
 * Used for the class lists, transcripts and printed registers, so none of them needs a document library.
 *
 * A document is built from blocks (strings of WordprocessingML) made by `para` and `table`, then packed by `docx`.
 *
 * @author Kwasi Adabo Boakye
 */

import { zip } from './zip.js';

/**
 * Escapes text for an XML text node or attribute, dropping characters XML cannot hold.
 *
 * @param {*} value The text.
 * @returns {string}
 */
export const esc = (value) =>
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
 * @param {{ bold?: boolean, italic?: boolean, size?: number }} [style] Bold, italic, and the size in half-points.
 * @returns {string} WordprocessingML.
 */
export function run(text, { bold = false, italic = false, size } = {}) {
  const rPr = `${bold ? '<w:b/><w:bCs/>' : ''}${italic ? '<w:i/><w:iCs/>' : ''}${
    size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''
  }`;
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

/**
 * A paragraph.
 *
 * @param {string} [text=''] The text.
 * @param {{ bold?: boolean, italic?: boolean, size?: number, center?: boolean, pageBreakBefore?: boolean,
 *   before?: number, after?: number, keepNext?: boolean }} [style] Formatting; spacing in twips.
 * @returns {string} WordprocessingML.
 */
export function para(text = '', style = {}) {
  const { center, pageBreakBefore, before, after, keepNext } = style;
  const spacing =
    before !== undefined || after !== undefined
      ? `<w:spacing${before !== undefined ? ` w:before="${before}"` : ''}${after !== undefined ? ` w:after="${after}"` : ''}/>`
      : '';
  const pPr = `${keepNext ? '<w:keepNext/>' : ''}${pageBreakBefore ? '<w:pageBreakBefore/>' : ''}${spacing}${center ? '<w:jc w:val="center"/>' : ''}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${text ? run(text, style) : ''}</w:p>`;
}

/**
 * A ruled table with a header row repeated on every page.
 *
 * @param {Array<[string, number]>} columns Header text and width in twips of each column.
 * @param {string[][][]} rows Rows of cells, each cell a list of lines.
 * @param {{ headerSize?: number }} [options] Size of the header text in half-points.
 * @returns {string} WordprocessingML.
 */
export function table(columns, rows, { headerSize = 22 } = {}) {
  const cell = (lines, width, style) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${(lines.length ? lines : [''])
      .map((l) => para(l, style))
      .join('')}</w:tc>`;
  const row = (cells, header) =>
    `<w:tr><w:trPr><w:cantSplit/>${header ? '<w:tblHeader/>' : ''}</w:trPr>${cells
      .map((lines, i) => cell(lines, columns[i][1], header ? { bold: true, size: headerSize } : undefined))
      .join('')}</w:tr>`;
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const total = columns.reduce((n, [, w]) => n + w, 0);
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders>` +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') +
    '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/>' +
    '<w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' +
    columns.map(([, w]) => `<w:gridCol w:w="${w}"/>`).join('') +
    '</w:tblGrid>' +
    row(
      columns.map(([h]) => [h]),
      true,
    ) +
    rows.map((r) => row(r, false)).join('') +
    '</w:tbl>'
  );
}

/**
 * The document part: the blocks on A4 or Letter paper with one-inch margins and a footer on every page.
 *
 * @param {string[]} blocks Paragraphs and tables.
 * @param {{ landscape?: boolean }} [options]
 * @returns {string} The document.xml part.
 */
export function documentXml(blocks, { landscape = false } = {}) {
  const size = landscape
    ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>'
    : '<w:pgSz w:w="11906" w:h="16838"/>';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<w:body>${blocks.join('')}<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/>${size}` +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>' +
    '</w:sectPr></w:body></w:document>'
  );
}

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" ' +
  'w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-GB"/>' +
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
 * Packs a document into a .docx file.
 *
 * @param {object} doc
 * @param {string} doc.title Title in the document properties and the footer.
 * @param {string[]} doc.blocks Paragraphs and tables from `para` and `table`.
 * @param {boolean} [doc.landscape=false] Landscape A4 instead of portrait.
 * @param {Date} [doc.now=new Date()] Creation time.
 * @returns {Buffer}
 */
export function docx({ title, blocks, landscape = false, now = new Date() }) {
  const footer =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run(`${title} · Page `, { size: 16 })}` +
    '<w:fldSimple w:instr=" PAGE "><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>';
  const core =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${esc(title)}</dc:title><dc:creator>MARMS</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now.toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created>` +
    '</cp:coreProperties>';
  return zip(
    [
      { name: '[Content_Types].xml', data: CONTENT_TYPES },
      { name: '_rels/.rels', data: ROOT_RELS },
      { name: 'word/document.xml', data: documentXml(blocks, { landscape }) },
      { name: 'word/_rels/document.xml.rels', data: DOCUMENT_RELS },
      { name: 'word/styles.xml', data: STYLES },
      { name: 'word/footer1.xml', data: footer },
      { name: 'docProps/core.xml', data: core },
    ],
    now,
  );
}
