/**
 * The catalogue form for an item, in sections: identification, description, shelving and condition, acquisition,
 * and access. Used both to register a new item (only the first sections are shown) and to catalogue it.
 *
 * @author Kwasi Adabo Boakye
 */

import { Card, CardHeader, CardBody, Field, Input, Textarea, Select, Checkbox } from '../../components/ui/index.js';
import { Link } from 'react-router-dom';
import { useCan } from '../../hooks/useCan.js';
import { ShelfSelect } from '../shelves/ShelfSelect.jsx';
import { UnitSelect } from '../units/UnitSelect.jsx';
import { useUnitsRequired } from '../units/units.js';
import { ITEM_TYPES, ACCESS_LEVELS, CONDITIONS, ACQUISITION_METHODS } from './labels.js';

// The catalogue fields, with their empty values, in the order the form shows them.
export const EMPTY_ITEM = {
  itemType: 'book',
  title: '',
  creator: '',
  publisher: '',
  placeOfPublication: '',
  dateExpression: '',
  yearStart: '',
  yearEnd: '',
  language: '',
  subjects: [],
  description: '',
  extent: '',
  condition: '',
  callNumber: '',
  shelfId: '',
  unitId: '',
  identifier: '',
  acquisitionMethod: '',
  acquiredFrom: '',
  acquisitionDate: '',
  acquisitionNote: '',
  rightsStatement: '',
  accessLevel: 'description_only',
  copiesAllowed: true,
  needsDigitisation: false,
  internalNotes: '',
};

/**
 * Copies the catalogue fields of an item into form values, turning missing values into empty strings.
 *
 * @param {object} item The item from the API.
 * @returns {object}
 */
export const toForm = (item) =>
  Object.fromEntries(
    Object.entries(EMPTY_ITEM).map(([k, empty]) => [k, item[k] === null || item[k] === undefined ? empty : item[k]]),
  );

/**
 * Turns form values into the request body: years become numbers, and unchanged fields are left out when the
 * original is given (so a save sends only what was changed).
 *
 * @param {object} values Form values.
 * @param {object} [original] The values the form started from.
 * @returns {object}
 */
export function toBody(values, original) {
  const out = {};
  for (const [k, v] of Object.entries(values)) {
    if (original && JSON.stringify(original[k]) === JSON.stringify(v)) continue;
    out[k] = ['yearStart', 'yearEnd'].includes(k) ? (v === '' ? null : Number(v)) : v;
  }
  return out;
}

/**
 * Renders the form sections.
 *
 * @param {object} props
 * @param {object} props.values Current values.
 * @param {(values: object) => void} props.onChange Called with the new values.
 * @param {Record<string, string>} [props.errors] Field errors from the server.
 * @param {boolean} [props.readOnly] Show the values without allowing changes.
 * @param {boolean} [props.registering] Show only what is needed to register a new item.
 * @param {string[]} [props.missing] Required fields still empty, highlighted.
 * @param {object} [props.shelf] The item's saved shelf, so a retired shelf still shows.
 * @param {object} [props.unit] The item's saved unit, so a retired unit still shows.
 * @returns {JSX.Element}
 */
export function ItemForm({
  values,
  onChange,
  errors = {},
  readOnly = false,
  registering = false,
  missing = [],
  shelf,
  unit,
}) {
  const { can } = useCan();
  const unitRequired = useUnitsRequired();
  /**
   * Builds the props that bind a text control to a field.
   *
   * @param {string} k Field name.
   * @returns {object}
   */
  const bind = (k) => ({
    value: values[k] ?? '',
    onChange: (e) => onChange({ ...values, [k]: e.target.value }),
    disabled: readOnly,
    invalid: Boolean(errors[k]),
  });
  /**
   * Marks a required field that is still empty.
   *
   * @param {string} k Field name.
   * @returns {string|undefined}
   */
  const need = (k) => (missing.includes(k) ? 'Needed before approval' : undefined);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Identification" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Unit"
            className="sm:col-span-2"
            required={unitRequired}
            help="The library unit this item belongs to"
            error={errors.unitId}
            hint={
              can('units.manage') &&
              !readOnly && (
                <Link to="/staff/units" className="text-brand-700 hover:underline">
                  Manage units
                </Link>
              )
            }
          >
            <UnitSelect {...bind('unitId')} current={unit} />
          </Field>
          <Field label="Type" required error={errors.itemType}>
            <Select {...bind('itemType')}>
              {Object.entries(ITEM_TYPES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Identifier" help="ISBN, ISSN or another number printed on the item" error={errors.identifier}>
            <Input {...bind('identifier')} maxLength={120} />
          </Field>
          <Field label="Title" required className="sm:col-span-2" error={errors.title}>
            <Input {...bind('title')} maxLength={1000} />
          </Field>
          <Field label="Creator" help="Author, photographer, correspondent or organisation" error={errors.creator}>
            <Input {...bind('creator')} maxLength={500} />
          </Field>
          <Field label="Publisher" error={errors.publisher}>
            <Input {...bind('publisher')} maxLength={500} />
          </Field>
          <Field label="Place of publication" error={errors.placeOfPublication}>
            <Input {...bind('placeOfPublication')} maxLength={255} />
          </Field>
          <Field
            label="Date as written"
            help="For example 1958, March 1961 or c. 1970s"
            error={errors.dateExpression || need('dates')}
          >
            <Input {...bind('dateExpression')} maxLength={255} />
          </Field>
          <Field label="From year" help="Four digits, used for searching" error={errors.yearStart}>
            <Input {...bind('yearStart')} inputMode="numeric" maxLength={4} />
          </Field>
          <Field label="To year" help="Leave empty for a single year" error={errors.yearEnd}>
            <Input {...bind('yearEnd')} inputMode="numeric" maxLength={4} />
          </Field>
          <Field label="Language" error={errors.language || need('language')}>
            <Input {...bind('language')} maxLength={100} placeholder="English" />
          </Field>
          <Field label="Extent" help="For example 1 volume, 240 pages" error={errors.extent || need('extent')}>
            <Input {...bind('extent')} maxLength={255} />
          </Field>
        </CardBody>
      </Card>

      {!registering && (
        <Card>
          <CardHeader title="Description" />
          <CardBody className="grid gap-4">
            <Field
              label="Description"
              help="What the item is about and what it contains. Shown on the public portal."
              error={errors.description || need('description')}
            >
              <Textarea {...bind('description')} rows={6} maxLength={20000} />
            </Field>
            <Field label="Subjects" help="Separate subjects with commas" error={errors.subjects}>
              <Input
                value={(values.subjects || []).join(', ')}
                disabled={readOnly}
                onChange={(e) =>
                  onChange({
                    ...values,
                    subjects: e.target.value
                      .split(',')
                      .map((x) => x.trimStart())
                      .filter((x, i, all) => x || i === all.length - 1),
                  })
                }
                onBlur={() =>
                  onChange({ ...values, subjects: (values.subjects || []).map((x) => x.trim()).filter(Boolean) })
                }
              />
            </Field>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="Shelving and condition" />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Call number" error={errors.callNumber}>
            <Input {...bind('callNumber')} maxLength={120} />
          </Field>
          <Field
            label="Shelf location"
            error={errors.shelfId || need('shelfId')}
            hint={
              can('shelves.manage') &&
              !readOnly && (
                <Link to="/staff/shelves" className="text-brand-700 hover:underline">
                  Manage shelves
                </Link>
              )
            }
          >
            <ShelfSelect {...bind('shelfId')} current={shelf} />
          </Field>
          <Field label="Condition" error={errors.condition}>
            <Select {...bind('condition')} placeholder="Not recorded">
              {Object.entries(CONDITIONS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Acquisition" description="Not shown on the public portal." />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="How it was acquired" error={errors.acquisitionMethod}>
            <Select {...bind('acquisitionMethod')} placeholder="Not recorded">
              {Object.entries(ACQUISITION_METHODS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Acquired from" help="Donor, seller or depositor" error={errors.acquiredFrom}>
            <Input {...bind('acquiredFrom')} maxLength={255} />
          </Field>
          <Field label="Date acquired" error={errors.acquisitionDate}>
            <Input type="date" {...bind('acquisitionDate')} />
          </Field>
          <Field label="Acquisition note" className="sm:col-span-3" error={errors.acquisitionNote}>
            <Textarea {...bind('acquisitionNote')} rows={2} maxLength={2000} />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Access" />
        <CardBody className="grid gap-4">
          <fieldset disabled={readOnly}>
            <legend className="mb-2 text-[13px] font-semibold">Who can see it on the public portal</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {Object.entries(ACCESS_LEVELS).map(([v, a]) => (
                <label
                  key={v}
                  className={`cursor-pointer rounded-lg border p-3 text-sm ${values.accessLevel === v ? 'border-brand-600 bg-brand-50' : 'border-line'}`}
                >
                  <input
                    type="radio"
                    name="accessLevel"
                    className="mr-2"
                    checked={values.accessLevel === v}
                    onChange={() => onChange({ ...values, accessLevel: v })}
                  />
                  <span className="font-semibold">{a.label}</span>
                  <span className="mt-1 block text-xs text-ink-soft">{a.help}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Checkbox
              label="Copies may be requested"
              description="Members can ask for a copy or scan of this item."
              checked={values.copiesAllowed}
              disabled={readOnly}
              onChange={(e) => onChange({ ...values, copiesAllowed: e.target.checked })}
            />
            <Checkbox
              label="Should be digitised"
              description="A reminder that this item is to be scanned."
              checked={values.needsDigitisation}
              disabled={readOnly}
              onChange={(e) => onChange({ ...values, needsDigitisation: e.target.checked })}
            />
          </div>
          {!registering && (
            <Field
              label="Rights statement"
              help="Shown to the public, for example on reuse"
              error={errors.rightsStatement}
            >
              <Input {...bind('rightsStatement')} maxLength={1000} />
            </Field>
          )}
          <Field label="Internal notes" help="Seen by staff only" error={errors.internalNotes}>
            <Textarea {...bind('internalNotes')} rows={3} maxLength={4000} />
          </Field>
        </CardBody>
      </Card>
    </div>
  );
}
