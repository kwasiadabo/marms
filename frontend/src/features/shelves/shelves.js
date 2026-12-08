/**
 * Shared helpers for the list of shelves: loading it and arranging it by area.
 *
 * @author Kwasi Adabo Boakye
 */

import { useApi } from '../../lib/query.js';

// Sorts names the way people read them: "shelf 2" before "shelf 10".
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Loads the shelves, with the number of items on each.
 *
 * @param {boolean} [includeRetired=false] Also return retired shelves (for the shelves page).
 * @returns {import('@tanstack/react-query').UseQueryResult}
 */
export const useShelves = (includeRetired = false) =>
  useApi('shelves', '/shelves', includeRetired ? { includeRetired: true } : undefined, { staleTime: 60_000 });

/**
 * Groups shelves by area, areas and shelves in reading order, with shelves that have no area last.
 *
 * @param {object[]} shelves The shelves.
 * @returns {Array<{ area: string, shelves: object[] }>}
 */
export function groupByArea(shelves = []) {
  const groups = new Map();
  for (const s of shelves) {
    const area = s.area || '';
    if (!groups.has(area)) groups.set(area, []);
    groups.get(area).push(s);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : collator.compare(a, b)))
    .map(([area, list]) => ({ area, shelves: list.sort((x, y) => collator.compare(x.name, y.name)) }));
}
