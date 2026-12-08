/**
 * Dropdown for choosing the library unit an item or digitisation project belongs to. A record already in a retired
 * unit keeps showing it (marked as retired) so saving other changes does not lose it.
 *
 * @author Kwasi Adabo Boakye
 */

import { forwardRef } from 'react';
import { Select } from '../../components/ui/index.js';
import { useUnits } from './units.js';

/**
 * Renders the unit dropdown.
 *
 * @param {object} props Select props; `value` is the unit id.
 * @param {{ id: string, name: string, code?: string, active?: boolean }} [props.current] The saved unit, if any.
 * @returns {JSX.Element}
 */
export const UnitSelect = forwardRef(function UnitSelect({ current, value, ...props }, ref) {
  const { data, isLoading, error } = useUnits();
  const units = data?.data || [];
  const missingCurrent = current && current.id === value && !units.some((u) => u.id === current.id);
  const placeholder = isLoading
    ? 'Loading record groups…'
    : error
      ? 'Record groups could not be loaded'
      : units.length
        ? 'Choose a record group'
        : 'No record groups set up yet';
  return (
    <Select ref={ref} value={value} placeholder={placeholder} {...props}>
      {missingCurrent && (
        <option value={current.id}>
          {current.name}
          {current.active === false ? ' (retired)' : ''}
        </option>
      )}
      {units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.code} · {u.name}
        </option>
      ))}
    </Select>
  );
});
