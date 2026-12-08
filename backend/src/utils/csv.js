/**
 * Helpers for writing CSV exports safely.
 *
 * @author Kwasi Adabo Boakye
 */

/**
 * Neutralises a value that a spreadsheet program would otherwise run as a formula (CSV or "formula" injection).
 *
 * Exported files contain text typed by users, such as titles and names. A value starting with =, +, @, a tab or a
 * carriage return, or with - unless the whole value is a plain negative number, is prefixed with an apostrophe so
 * Excel and LibreOffice show it as text instead of evaluating it. Numbers, dates and ordinary text are unchanged.
 *
 * @param {*} value The cell value.
 * @returns {*} The value, made safe when it is text.
 */
export function csvSafe(value) {
  if (typeof value !== 'string') return value;
  const formulaLike = /^[=+@\t\r]/.test(value) || (value.startsWith('-') && !/^-\d+(\.\d+)?$/.test(value));
  return formulaLike ? `'${value}` : value;
}

/**
 * Applies {@link csvSafe} to every value of a row object.
 *
 * @param {Record<string, *>} row The row.
 * @returns {Record<string, *>} A new row with every text value made safe.
 */
export const csvSafeRow = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, csvSafe(v)]));
