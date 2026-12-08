/**
 * Dropdown for choosing the class a record is placed in, among the classes of its record group, shown with their
 * references (MAG 2/2/1 Personal Letters of Nana Prempeh I). Sub-classes are indented under their class.
 *
 * @author Kwasi Adabo Boakye
 */

import { Select } from '../../components/ui/index.js';
import { useRecordGroup } from './units.js';

/**
 * Renders the class dropdown.
 *
 * @param {object} props Select props; `value` is the class id.
 * @param {string} [props.unitId] The record group whose classes are offered.
 * @param {{ id: string, code: string, title: string }} [props.current] The saved class, kept when retired.
 * @returns {JSX.Element}
 */
export function ClassSelect({ unitId, current, value, ...props }) {
  const { data, isLoading } = useRecordGroup(unitId);
  const group = data?.data;
  const classes = (group?.classes || []).filter((c) => c.active || c.id === value);
  const placeholder = !unitId
    ? 'Choose the record group first'
    : isLoading
      ? 'Loading classes…'
      : classes.length
        ? 'Not placed in a class yet'
        : 'This record group has no classes yet';
  const missingCurrent = current && current.id === value && !classes.some((c) => c.id === current.id);
  return (
    <Select value={value} placeholder={placeholder} {...props} disabled={props.disabled || !unitId}>
      {missingCurrent && (
        <option value={current.id}>
          {current.code} {current.title}
        </option>
      )}
      {classes.map((c) => (
        <option key={c.id} value={c.id}>
          {'  '.repeat(c.code.split('/').length - 1)}
          {c.reference} {c.title}
          {c.active ? '' : ' (retired)'}
        </option>
      ))}
    </Select>
  );
}
