/**
 * The description form for a record, in sections: arrangement (record group, class, archival reference), the record
 * itself, the court case or stool history it concerns (for those kinds of record), description and remarks,
 * location and condition, acquisition, and access. Used both to register a newly received record (the description
 * section is left for later) and to describe it.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Wand2 } from 'lucide-react';
import {
  Card,
  CardHeader,
  CardBody,
  Field,
  Input,
  Textarea,
  Select,
  Checkbox,
  Button,
} from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { ShelfSelect } from '../shelves/ShelfSelect.jsx';
import { UnitSelect } from '../units/UnitSelect.jsx';
import { ClassSelect } from '../units/ClassSelect.jsx';
import { useUnitsRequired } from '../units/units.js';
import {
  ITEM_TYPES,
  ACCESS_LEVELS,
  CONDITIONS,
  ACQUISITION_METHODS,
  CASE_NATURES,
  COURT_TYPES,
  STOOL_TYPES,
} from './labels.js';

// The description fields, with their empty values.
export const EMPTY_ITEM = {
  unitId: '',
  classId: '',
  archivalReference: '',
  identifier: '',
  itemType: 'file',
  volumes: '',
  title: '',
  creator: '',
  publisher: '',
  placeOfPublication: '',
  dateExpression: '',
  yearStart: '',
  yearEnd: '',
  language: 'English',
  extent: '',
  court: '',
  caseNumber: '',
  plaintiff: '',
  defendant: '',
  caseNature: '',
  stool: '',
  division: '',
  informant: '',
  recorder: '',
  subjects: [],
  description: '',
  remarks: '',
  condition: '',
  shelfId: '',
  acquisitionMethod: '',
  acquiredFrom: '',
  acquisitionDate: '',
  acquisitionNote: '',
  rightsStatement: '',
  accessLevel: '',
  closedUntil: '',
  copiesAllowed: true,
  needsDigitisation: false,
  internalNotes: '',
};

const NUMBERS = ['yearStart', 'yearEnd', 'volumes'];

/**
 * Copies the fields of a record into form values, turning missing values into empty strings.
 *
 * @param {object} item The record from the API.
 * @returns {object}
 */
export const toForm = (item) =>
  Object.fromEntries(
    Object.entries(EMPTY_ITEM).map(([k, empty]) => [k, item[k] === null || item[k] === undefined ? empty : item[k]]),
  );

/**
 * Turns form values into the request body: numbers become numbers, an access level left unchosen is left out (the
 * thirty-year rule then decides), and unchanged fields are left out when the original is given (so a save sends only
 * what was changed).
 *
 * @param {object} values Form values.
 * @param {object} [original] The values the form started from.
 * @returns {object}
 */
export function toBody(values, original) {
  const out = {};
  for (const [k, v] of Object.entries(values)) {
    if (original && JSON.stringify(original[k]) === JSON.stringify(v)) continue;
    if (k === 'accessLevel' && !v) continue;
    out[k] = NUMBERS.includes(k) ? (v === '' || v === null ? null : Number(v)) : v;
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
 * @param {boolean} [props.registering] Registering a newly received record: the description section is left out.
 * @param {string[]} [props.missing] Required fields still empty, highlighted.
 * @param {object} [props.shelf] The record's saved location, so a retired one still shows.
 * @param {object} [props.unit] The record's saved record group, so a retired one still shows.
 * @param {object} [props.recordClass] The record's saved class, so a retired one still shows.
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
  recordClass,
}) {
  const { can } = useCan();
  const unitRequired = useUnitsRequired();
  const [suggesting, setSuggesting] = useState(false);
  const set = (patch) => onChange({ ...values, ...patch });
  /**
   * Builds the props that bind a text control to a field.
   *
   * @param {string} k Field name.
   * @returns {object}
   */
  const bind = (k) => ({
    value: values[k] ?? '',
    onChange: (e) => set({ [k]: e.target.value }),
    disabled: readOnly,
    invalid: Boolean(errors[k]),
  });
  /**
   * Marks a required field that is still empty.
   *
   * @param {string} k Field name.
   * @returns {string|undefined}
   */
  const need = (k) => (missing.includes(k) ? 'Needed before release' : undefined);

  /**
   * Fills in the next free reference in the chosen class.
   *
   * @returns {Promise<void>}
   */
  const suggestReference = async () => {
    setSuggesting(true);
    try {
      const { data } = await api.get(`/units/classes/${values.classId}/next-reference`);
      set({ archivalReference: data.data.reference });
    } finally {
      setSuggesting(false);
    }
  };

  /**
   * Updates a party to a case, and the title with it while the title still follows the parties.
   *
   * @param {'plaintiff'|'defendant'} k Which party.
   * @param {string} v The name.
   */
  const setParty = (k, v) => {
    const next = { ...values, [k]: v };
    const auto = (x) => (x.plaintiff || x.defendant ? `${x.plaintiff || '…'} vrs. ${x.defendant || '…'}` : '');
    if (!values.title || values.title === auto(values)) next.title = auto(next);
    onChange(next);
  };

  const isCourt = COURT_TYPES.includes(values.itemType);
  const isStool = STOOL_TYPES.includes(values.itemType);
  const isPublication = ['publication', 'newspaper'].includes(values.itemType);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Arrangement" description="Where the record sits in the archive's arrangement." />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Record group"
            required={unitRequired}
            error={errors.unitId || need('unitId')}
            hint={
              can('units.manage') &&
              !readOnly && (
                <Link to="/staff/units" className="text-brand-700 hover:underline">
                  Manage record groups
                </Link>
              )
            }
          >
            <UnitSelect
              value={values.unitId ?? ''}
              disabled={readOnly}
              invalid={Boolean(errors.unitId)}
              current={unit}
              onChange={(e) => set({ unitId: e.target.value, classId: '' })}
            />
          </Field>
          <Field label="Class" error={errors.classId}>
            <ClassSelect
              unitId={values.unitId}
              value={values.classId ?? ''}
              current={recordClass}
              disabled={readOnly}
              invalid={Boolean(errors.classId)}
              onChange={(e) => set({ classId: e.target.value })}
            />
          </Field>
          <Field
            label="Archival reference"
            help="Record group, class and number, such as MAG 1/6/23"
            error={errors.archivalReference || need('archivalReference')}
          >
            <div className="flex gap-2">
              <Input {...bind('archivalReference')} maxLength={60} className="font-mono" placeholder="MAG 1/6/23" />
              {!readOnly && values.classId && (
                <Button
                  type="button"
                  variant="secondary"
                  icon={Wand2}
                  loading={suggesting}
                  onClick={suggestReference}
                  title="Use the next free number in this class"
                >
                  Next
                </Button>
              )}
            </div>
          </Field>
          <Field
            label="Former reference"
            help="As written on the record, such as (0079) or No. 26/30-32"
            error={errors.identifier}
          >
            <Input {...bind('identifier')} maxLength={120} />
          </Field>
          <Field label="Kind of record" required error={errors.itemType}>
            <Select {...bind('itemType')}>
              {Object.entries(ITEM_TYPES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Volumes" help="Number of volumes or files" error={errors.volumes}>
            <Input {...bind('volumes')} inputMode="numeric" maxLength={5} />
          </Field>
        </CardBody>
      </Card>

      {isCourt && (
        <Card>
          <CardHeader title="Court case" description="The title follows the parties: Plaintiff vrs. Defendant." />
          <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Plaintiff" error={errors.plaintiff}>
              <Input
                value={values.plaintiff ?? ''}
                disabled={readOnly}
                maxLength={500}
                onChange={(e) => setParty('plaintiff', e.target.value)}
              />
            </Field>
            <Field label="Defendant" error={errors.defendant}>
              <Input
                value={values.defendant ?? ''}
                disabled={readOnly}
                maxLength={500}
                onChange={(e) => setParty('defendant', e.target.value)}
              />
            </Field>
            <Field label="Court" help="Such as A2, B, B3, C or D" error={errors.court}>
              <Input {...bind('court')} maxLength={60} />
            </Field>
            <Field label="Case number" help="Such as 24/46" error={errors.caseNumber}>
              <Input {...bind('caseNumber')} maxLength={60} />
            </Field>
            <Field label="Nature of the case" error={errors.caseNature}>
              <Select {...bind('caseNature')} placeholder="Not recorded">
                {Object.entries(CASE_NATURES).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </CardBody>
        </Card>
      )}

      {isStool && (
        <Card>
          <CardHeader title="Stool history" />
          <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Stool" error={errors.stool}>
              <Input {...bind('stool')} maxLength={255} />
            </Field>
            <Field label="Division" error={errors.division}>
              <Input {...bind('division')} maxLength={255} />
            </Field>
            <Field label="Informant" help="Who gave the history" error={errors.informant}>
              <Input {...bind('informant')} maxLength={255} />
            </Field>
            <Field label="Recorded by" error={errors.recorder}>
              <Input {...bind('recorder')} maxLength={255} />
            </Field>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="The record" />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Title" required className="sm:col-span-2" error={errors.title}>
            <Input {...bind('title')} maxLength={1000} />
          </Field>
          <Field
            label="Creator or correspondents"
            help="The office, council or person that created it, or who wrote to whom"
            error={errors.creator}
            className="sm:col-span-2"
          >
            <Input {...bind('creator')} maxLength={500} />
          </Field>
          {isPublication && (
            <>
              <Field label="Publisher" error={errors.publisher}>
                <Input {...bind('publisher')} maxLength={500} />
              </Field>
              <Field label="Place of publication" error={errors.placeOfPublication}>
                <Input {...bind('placeOfPublication')} maxLength={255} />
              </Field>
            </>
          )}
          <Field
            label="Date as written"
            help="For example 1946, 1935-45 or c. 1950s"
            error={errors.dateExpression || need('dates')}
          >
            <Input {...bind('dateExpression')} maxLength={255} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="From year" help="Four digits" error={errors.yearStart}>
              <Input {...bind('yearStart')} inputMode="numeric" maxLength={4} />
            </Field>
            <Field label="To year" help="Empty for one year" error={errors.yearEnd}>
              <Input {...bind('yearEnd')} inputMode="numeric" maxLength={4} />
            </Field>
          </div>
          <Field label="Language" error={errors.language}>
            <Input {...bind('language')} maxLength={100} placeholder="English" />
          </Field>
          <Field label="Extent" help="Pages or other extent, if known" error={errors.extent}>
            <Input {...bind('extent')} maxLength={255} />
          </Field>
        </CardBody>
      </Card>

      {!registering && (
        <Card>
          <CardHeader title="Description" />
          <CardBody className="grid grid-cols-1 gap-4">
            <Field
              label="Description"
              help="What the record contains. Shown in the public finding aids unless the record is for staff only."
              error={errors.description}
            >
              <Textarea {...bind('description')} rows={5} maxLength={20000} />
            </Field>
            <Field label="Subjects" help="Separate subjects with commas" error={errors.subjects}>
              <Input
                value={(values.subjects || []).join(', ')}
                disabled={readOnly}
                onChange={(e) =>
                  set({
                    subjects: e.target.value
                      .split(',')
                      .map((x) => x.trimStart())
                      .filter((x, i, all) => x || i === all.length - 1),
                  })
                }
                onBlur={() => set({ subjects: (values.subjects || []).map((x) => x.trim()).filter(Boolean) })}
              />
            </Field>
            <Field label="Remarks" help="Shown in the Remarks column of the class list" error={errors.remarks}>
              <Input {...bind('remarks')} maxLength={2000} />
            </Field>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="Location and condition" />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Location"
            error={errors.shelfId || need('shelfId')}
            hint={
              can('shelves.manage') &&
              !readOnly && (
                <Link to="/staff/shelves" className="text-brand-700 hover:underline">
                  Manage locations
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
        <CardHeader title="Acquisition" description="How the archive received it. Not shown publicly." />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="How it was received" error={errors.acquisitionMethod}>
            <Select {...bind('acquisitionMethod')} placeholder="Not recorded">
              {Object.entries(ACQUISITION_METHODS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Received from" help="Council, office or donor" error={errors.acquiredFrom}>
            <Input {...bind('acquiredFrom')} maxLength={255} />
          </Field>
          <Field label="Date received" error={errors.acquisitionDate}>
            <Input type="date" {...bind('acquisitionDate')} />
          </Field>
          <Field label="Note" className="sm:col-span-3" error={errors.acquisitionNote}>
            <Textarea {...bind('acquisitionNote')} rows={2} maxLength={2000} />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Access" />
        <CardBody className="grid grid-cols-1 gap-4">
          <fieldset disabled={readOnly}>
            <legend className="mb-2 text-[13px] font-semibold">Access</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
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
                    onChange={() => set({ accessLevel: v })}
                  />
                  <span className="font-semibold">{a.label}</span>
                  <span className="mt-1 block text-xs text-ink-soft">{a.help}</span>
                </label>
              ))}
            </div>
            {!values.accessLevel && (
              <p className="mt-2 text-xs text-ink-soft">
                Left unchosen, the thirty-year rule decides: closed while the record is under thirty years old,
                otherwise open.
              </p>
            )}
          </fieldset>
          {values.accessLevel === 'closed' && (
            <Field
              label="Closed until"
              help="Empty: thirty years after the record's last date"
              error={errors.closedUntil}
              className="max-w-xs"
            >
              <Input type="date" {...bind('closedUntil')} />
            </Field>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Checkbox
              label="Copies may be requested"
              description="Searchers can ask for a copy, with the Archivist's approval."
              checked={values.copiesAllowed}
              disabled={readOnly}
              onChange={(e) => set({ copiesAllowed: e.target.checked })}
            />
            <Checkbox
              label="Should be digitised"
              description="A reminder that this record is to be scanned."
              checked={values.needsDigitisation}
              disabled={readOnly}
              onChange={(e) => set({ needsDigitisation: e.target.checked })}
            />
          </div>
          {!registering && (
            <Field
              label="Rights statement"
              help="Shown with the record, for example on reuse"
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
