/**
 * Loading the library's units.
 *
 * @author Kwasi Adabo Boakye
 */

import { useApi } from '../../lib/query.js';

/**
 * Loads the units, with the number of items and digitisation projects in each.
 *
 * @param {boolean} [includeRetired=false] Also return retired units (for the units page and list filters).
 * @returns {import('@tanstack/react-query').UseQueryResult}
 */
export const useUnits = (includeRetired = false) =>
  useApi('units', '/units', includeRetired ? { includeRetired: true } : undefined, { staleTime: 60_000 });

/**
 * Tells whether at least one unit is in use, in which case new items and projects must name theirs.
 *
 * @returns {boolean}
 */
export function useUnitsRequired() {
  return (useUnits().data?.data ?? []).length > 0;
}
