/**
 * Access to records: the thirty-year rule and the access a record has today.
 *
 * The Manhyia Archives apply "the thirty year access rule" to the inspection of records. A record whose last date is
 * less than thirty years ago is registered as closed by default, and opens on the 1st of January after its thirty
 * years have passed: a file whose last date is 1995 opens on 1 January 2026. Staff can set another date, or open,
 * restrict or close any record.
 *
 * @author Kwasi Adabo Boakye
 */

export const ACCESS_RULE_YEARS = 30;

/**
 * The last year a record covers.
 *
 * @param {{ yearStart?: number|null, yearEnd?: number|null }} item The record.
 * @returns {number|null}
 */
const lastYear = (item) => Number(item.yearEnd || item.yearStart) || null;

/**
 * The date a closed record opens under the thirty-year rule, or nothing when it has no year.
 *
 * @param {{ yearStart?: number|null, yearEnd?: number|null }} item The record.
 * @returns {string|null} An ISO date (YYYY-MM-DD).
 */
export function closedUntilFor(item) {
  const last = lastYear(item);
  return last ? `${last + ACCESS_RULE_YEARS + 1}-01-01` : null;
}

/**
 * The access a newly registered record gets when none is chosen: closed while it is under thirty years old, otherwise
 * open.
 *
 * @param {{ yearStart?: number|null, yearEnd?: number|null }} item The record.
 * @param {Date} [now=new Date()]
 * @returns {'open'|'closed'}
 */
export function defaultAccessLevel(item, now = new Date()) {
  const last = lastYear(item);
  return last && last + ACCESS_RULE_YEARS >= now.getFullYear() ? 'closed' : 'open';
}

/**
 * The access a record has today: a closed record whose date has passed is open.
 *
 * @param {{ accessLevel: string, closedUntil?: string|Date|null }} item The record.
 * @param {Date} [now=new Date()]
 * @returns {'open'|'closed'|'restricted'|'staff_only'}
 */
export function effectiveAccess(item, now = new Date()) {
  if (item.accessLevel === 'closed' && item.closedUntil && new Date(item.closedUntil) <= now) return 'open';
  return item.accessLevel;
}

/**
 * Writes an archival reference the same way every time: in capitals ("MAG 9/A2/2/1"), single spaces, a space after
 * "MAG" and none around slashes.
 *
 * @param {string|null|undefined} ref As entered.
 * @returns {string|null}
 */
export function normaliseReference(ref) {
  if (!ref) return null;
  const tidy = String(ref)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/^mag\.?\s*/i, 'MAG ')
    .toUpperCase();
  return tidy || null;
}
