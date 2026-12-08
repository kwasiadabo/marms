/**
 * Dropdown for choosing an item's shelf from the library's list of shelves, grouped by area. An item already on a
 * retired shelf keeps showing it (marked as retired) so saving other changes does not lose it.
 *
 * @author Kwasi Adabo Boakye
 */

import { forwardRef } from 'react';
import { Select } from '../../components/ui/index.js';
import { useShelves, groupByArea } from './shelves.js';

/**
 * Renders the shelf dropdown.
 *
 * @param {object} props Select props; `value` is the shelf id.
 * @param {{ id: string, name: string, active?: boolean }} [props.current] The item's saved shelf, if any.
 * @returns {JSX.Element}
 */
export const ShelfSelect = forwardRef(function ShelfSelect({ current, value, ...props }, ref) {
  const { data, isLoading, error } = useShelves();
  const shelves = data?.data || [];
  const missingCurrent = current && current.id === value && !shelves.some((s) => s.id === current.id);
  const placeholder = isLoading
    ? 'Loading locations…'
    : error
      ? 'Locations could not be loaded'
      : shelves.length
        ? 'Choose a location'
        : 'No locations set up yet';
  return (
    <Select ref={ref} value={value} placeholder={placeholder} {...props}>
      {missingCurrent && (
        <option value={current.id}>
          {current.name}
          {current.active === false ? ' (retired)' : ''}
        </option>
      )}
      {groupByArea(shelves).map(({ area, shelves: list }) =>
        area ? (
          <optgroup key={area} label={area}>
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        ) : (
          list.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))
        ),
      )}
    </Select>
  );
});
