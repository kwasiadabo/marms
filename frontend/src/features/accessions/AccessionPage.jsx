/**
 * One accession: what arrived and from whom, the lines received, the supporting documents, and its progress from
 * draft to closed.
 *
 * While it is a draft (or queried back) the Archivist fills in the details and the lines; what the Senior Archivist
 * needs is listed until it is there. The Senior Archivist approves it line by line, queries it back or rejects it, and
 * can put it in quarantine. Once approved, accepted lines are made into records in a class (numbered on from the last
 * reference there) or added to records already in the catalogue, and the accession is closed. The acknowledgement for
 * the depositor is printed from here.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Download,
  FilePlus2,
  Link2,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApi, useApiMutation, post, patch, put, del } from '../../lib/query.js';
import { api, download, errorMessage, fieldErrors } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  MetaList,
  PageLoader,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { UnitSelect } from '../units/UnitSelect.jsx';
import { ClassSelect } from '../units/ClassSelect.jsx';
import { ShelfSelect } from '../shelves/ShelfSelect.jsx';
import { ITEM_TYPES, ACCESS_LEVELS } from '../items/labels.js';
import { RecordPicker } from '../searchroom/SearcherParts.jsx';
import { useBodies } from './AccessionsPage.jsx';
import {
  ACCESSION_ACTIONS,
  ACCESSION_METHODS,
  ACCESSION_STATUS,
  BODY_KINDS,
  DOCUMENT_TYPES,
  LINE_STATUS,
} from './labels.js';

const DETAIL_FIELDS = [
  'title',
  'method',
  'depositingBodyId',
  'donorName',
  'contactPerson',
  'contactPhone',
  'receivedDate',
  'authority',
  'extent',
  'quantity',
  'dateRange',
  'physicalCondition',
  'provenance',
  'rightsStatement',
  'accessConditions',
  'unitId',
  'notes',
];
const NEW_LINE = { description: '', boxNumber: '', formerReference: '', dateRange: '', quantity: 1, condition: '' };

/**
 * The details form of a draft or queried accession.
 *
 * @param {object} props
 * @param {object} props.a The accession.
 * @param {Array<object>} props.key The query key to refresh.
 * @returns {JSX.Element}
 */
function DetailsForm({ a, queryKey }) {
  const bodies = useBodies();
  const start = () => Object.fromEntries(DETAIL_FIELDS.map((k) => [k, a[k] ?? '']));
  const [v, setV] = useState(start);
  const [errors, setErrors] = useState({});
  const [loadedVersion, setLoadedVersion] = useState(a.version);
  if (a.version !== loadedVersion) {
    setLoadedVersion(a.version);
    setV(start());
  }
  const dirty = DETAIL_FIELDS.some((k) => String(v[k] ?? '') !== String(a[k] ?? ''));
  const save = useApiMutation(
    () =>
      patch(`/accessions/${a.id}`, {
        ...Object.fromEntries(
          DETAIL_FIELDS.filter((k) => String(v[k] ?? '') !== String(a[k] ?? '')).map((k) => [k, v[k]]),
        ),
        version: a.version,
      }),
    {
      success: 'Saved',
      invalidate: [queryKey, 'accessions'],
      onSuccess: () => setErrors({}),
      onError: (err) => setErrors(fieldErrors(err)),
    },
  );
  const bind = (k) => ({ value: v[k] ?? '', onChange: (e) => setV({ ...v, [k]: e.target.value }) });
  const missing = new Set(a.missing.flatMap((m) => m.fields));
  const mark = (k) => (missing.has(k) && !String(v[k] ?? '').trim() ? 'Needed before submission' : undefined);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Card className="p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Title" required error={errors.title} className="md:col-span-2">
            <Input {...bind('title')} maxLength={500} />
          </Field>
          <Field label="How it came" error={errors.method}>
            <Select {...bind('method')}>
              {Object.entries(ACCESSION_METHODS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date received" error={errors.receivedDate} hint={mark('receivedDate')}>
            <Input type="date" {...bind('receivedDate')} />
          </Field>
          <Field label="Depositing body" error={errors.depositingBodyId} hint={mark('depositingBodyId')}>
            <Select {...bind('depositingBodyId')} placeholder="A donor not on the list">
              {bodies.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Donor or depositor" help="When not on the list" error={errors.donorName}>
            <Input {...bind('donorName')} maxLength={255} disabled={Boolean(v.depositingBodyId)} />
          </Field>
          <Field label="Contact person" error={errors.contactPerson}>
            <Input {...bind('contactPerson')} maxLength={200} />
          </Field>
          <Field label="Contact phone" error={errors.contactPhone}>
            <Input {...bind('contactPhone')} maxLength={40} inputMode="tel" />
          </Field>
          <Field
            label="Authority"
            help="Transfer letter, council minute or deed of gift, with its reference and date"
            error={errors.authority}
            hint={mark('authority')}
            className="md:col-span-2"
          >
            <Input {...bind('authority')} maxLength={1000} />
          </Field>
          <Field label="Extent" help="For example: 3 boxes, 0.5 metres" error={errors.extent} hint={mark('extent')}>
            <Input {...bind('extent')} maxLength={500} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Number of boxes or bundles" error={errors.quantity}>
              <Input type="number" min={0} {...bind('quantity')} />
            </Field>
            <Field label="Dates covered" help="1946-1958" error={errors.dateRange}>
              <Input {...bind('dateRange')} maxLength={60} />
            </Field>
          </div>
          <Field
            label="Condition on arrival"
            help="Damp, mould, insects, torn or brittle files"
            error={errors.physicalCondition}
            hint={mark('physicalCondition')}
            className="md:col-span-2"
          >
            <Textarea {...bind('physicalCondition')} rows={2} maxLength={4000} />
          </Field>
          <Field
            label="Provenance"
            help="Who made and kept the records before they came"
            error={errors.provenance}
            className="md:col-span-2"
          >
            <Textarea {...bind('provenance')} rows={2} maxLength={4000} />
          </Field>
          <Field label="Record group expected" error={errors.unitId}>
            <UnitSelect {...bind('unitId')} />
          </Field>
          <Field label="Rights" help="Who owns the papers, and what copying is allowed" error={errors.rightsStatement}>
            <Input {...bind('rightsStatement')} maxLength={1000} />
          </Field>
          <Field
            label="Conditions set by the depositor"
            help="For example: closed for 30 years, or not to be copied"
            error={errors.accessConditions}
            className="md:col-span-2"
          >
            <Textarea {...bind('accessConditions')} rows={2} maxLength={2000} />
          </Field>
          <Field label="Notes" error={errors.notes} className="md:col-span-2">
            <Textarea {...bind('notes')} rows={2} maxLength={4000} />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          {dirty && (
            <Button variant="ghost" onClick={() => setV(start())}>
              Undo changes
            </Button>
          )}
          <Button type="submit" disabled={!dirty} loading={save.isPending}>
            Save details
          </Button>
        </div>
      </Card>
    </form>
  );
}

/**
 * The details of an accession that can no longer be changed.
 *
 * @param {object} props
 * @param {object} props.a The accession.
 * @returns {JSX.Element}
 */
function DetailsView({ a }) {
  return (
    <Card className="p-5">
      <MetaList
        items={[
          { label: 'How it came', value: ACCESSION_METHODS[a.method] },
          { label: 'Date received', value: fmtDate(a.receivedDate) },
          {
            label: 'Received from',
            value: a.depositingBody ? `${a.depositingBody.name} (${BODY_KINDS[a.depositingBody.kind]})` : a.donorName,
          },
          { label: 'Contact', value: [a.contactPerson, a.contactPhone].filter(Boolean).join(', ') },
          { label: 'Authority', value: a.authority, wide: true },
          {
            label: 'Extent',
            value: [a.extent, a.quantity && `${a.quantity} boxes or bundles`].filter(Boolean).join(', '),
          },
          { label: 'Dates covered', value: a.dateRange },
          { label: 'Condition on arrival', value: a.physicalCondition, wide: true },
          { label: 'Provenance', value: a.provenance, wide: true },
          { label: 'Record group expected', value: a.unit && `${a.unit.code} ${a.unit.name}` },
          { label: 'Rights', value: a.rightsStatement },
          { label: 'Conditions set by the depositor', value: a.accessConditions, wide: true },
          { label: 'Notes', value: a.notes, wide: true },
          { label: 'Received by', value: a.receivedBy?.fullName },
          { label: 'Recorded by', value: a.createdBy?.fullName },
          { label: 'Submitted', value: a.submittedAt && `${fmtDateTime(a.submittedAt)} by ${a.submittedBy?.fullName}` },
          { label: 'Decided', value: a.decidedAt && `${fmtDateTime(a.decidedAt)} by ${a.decidedBy?.fullName}` },
        ]}
      />
    </Card>
  );
}

/**
 * The lines of a draft or queried accession, edited as a table, with a box for pasting a list.
 *
 * @param {object} props
 * @param {object} props.a The accession.
 * @param {Array<object>} props.queryKey The query key to refresh.
 * @returns {JSX.Element}
 */
function LinesEditor({ a, queryKey }) {
  const start = () =>
    a.lines.map((l) => ({
      id: l.id,
      description: l.description,
      boxNumber: l.boxNumber || '',
      formerReference: l.formerReference || '',
      dateRange: l.dateRange || '',
      quantity: l.quantity || 1,
      condition: l.condition || '',
    }));
  const [rows, setRows] = useState(start);
  const [loaded, setLoaded] = useState(a.lines);
  const [paste, setPaste] = useState(null);
  if (a.lines !== loaded) {
    setLoaded(a.lines);
    setRows(start());
  }
  const save = useApiMutation(
    () =>
      put(`/accessions/${a.id}/lines`, {
        lines: rows.filter((r) => r.description.trim()).map((r) => ({ ...r, quantity: Number(r.quantity) || 1 })),
      }),
    { success: 'Lines saved', invalidate: [queryKey, 'accessions'] },
  );
  const setRow = (i, k, val) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: val } : r)));
  const dirty = JSON.stringify(rows) !== JSON.stringify(start());
  const cell = (i, k, props = {}) => (
    <Input
      className="h-8 text-sm"
      value={rows[i][k]}
      onChange={(e) => setRow(i, k, e.target.value)}
      aria-label={`${k} of line ${i + 1}`}
      {...props}
    />
  );
  return (
    <Card>
      <CardHeader
        title="What was received"
        description="One line per file, volume or bundle, with the depositor's box number and reference as written on it."
        actions={
          <Button size="sm" variant="secondary" icon={FilePlus2} onClick={() => setPaste('')}>
            Paste a list
          </Button>
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="bg-canvas text-left text-xs text-ink-soft uppercase">
            <tr>
              <th className="w-10 px-3 py-2">#</th>
              <th className="px-2 py-2">Description</th>
              <th className="w-24 px-2 py-2">Box</th>
              <th className="w-32 px-2 py-2">Their reference</th>
              <th className="w-28 px-2 py-2">Dates</th>
              <th className="w-20 px-2 py-2">Vols</th>
              <th className="w-44 px-2 py-2">Condition</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={r.id || `new-${i}`}>
                <td className="px-3 py-1.5 text-xs text-ink-soft">{i + 1}</td>
                <td className="px-2 py-1.5">{cell(i, 'description', { maxLength: 1000 })}</td>
                <td className="px-2 py-1.5">{cell(i, 'boxNumber', { maxLength: 60 })}</td>
                <td className="px-2 py-1.5">{cell(i, 'formerReference', { maxLength: 120 })}</td>
                <td className="px-2 py-1.5">{cell(i, 'dateRange', { maxLength: 60 })}</td>
                <td className="px-2 py-1.5">{cell(i, 'quantity', { type: 'number', min: 1 })}</td>
                <td className="px-2 py-1.5">{cell(i, 'condition', { maxLength: 255 })}</td>
                <td className="px-2 py-1.5">
                  <button
                    type="button"
                    className="rounded p-1 text-ink-soft hover:bg-canvas hover:text-red-700"
                    aria-label={`Remove line ${i + 1}`}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3">
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => setRows([...rows, { ...NEW_LINE }])}>
          Add a line
        </Button>
        <span className="flex gap-2">
          {dirty && (
            <Button size="sm" variant="ghost" onClick={() => setRows(start())}>
              Undo changes
            </Button>
          )}
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
            Save lines
          </Button>
        </span>
      </div>
      <Dialog
        open={paste !== null}
        onClose={() => setPaste(null)}
        title="Paste a list"
        description="One line per file or volume. Columns copied from a spreadsheet are read as: description, box, their reference, dates."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaste(null)}>
              Cancel
            </Button>
            <Button
              disabled={!paste?.trim()}
              onClick={() => {
                const added = paste
                  .split(/\r?\n/)
                  .map((line) => line.split('\t').map((c) => c.trim()))
                  .filter((c) => c[0])
                  .map(([description, boxNumber = '', formerReference = '', dateRange = '']) => ({
                    ...NEW_LINE,
                    description: description.slice(0, 1000),
                    boxNumber,
                    formerReference,
                    dateRange,
                  }));
                setRows([...rows.filter((r) => r.description.trim()), ...added]);
                setPaste(null);
              }}
            >
              Add the lines
            </Button>
          </>
        }
      >
        <Textarea rows={10} value={paste || ''} onChange={(e) => setPaste(e.target.value)} autoFocus />
      </Dialog>
    </Card>
  );
}

/** How each stage of digitisation reads, and its badge colour. */
const DIGITISATION_STAGE = {
  not_sent: { label: 'Not sent for digitising', tone: 'neutral' },
  waiting: { label: 'Waiting for a batch', tone: 'amber' },
  in_batch: { label: 'In a batch', tone: 'blue' },
  digitised: { label: 'Digitised', tone: 'green' },
  recording: { label: 'Recording', tone: 'violet' },
};

/**
 * Where a record made from a line stands in digitisation: a badge, with a link to its batch while it is in one.
 *
 * @param {object} props
 * @param {object} [props.state] The record's state from the accession's digitisation summary.
 * @returns {JSX.Element|null}
 */
function DigitisationStage({ state }) {
  if (!state) return null;
  const { label, tone } = DIGITISATION_STAGE[state.stage] || DIGITISATION_STAGE.not_sent;
  if (state.stage === 'in_batch' && state.batch) {
    return (
      <Link to={`/staff/digitisation/batches/${state.batch.id}`} title="Open the batch" className="hover:opacity-80">
        <Badge tone={tone}>In batch {state.batch.batchNumber}</Badge>
      </Link>
    );
  }
  return (
    <Badge tone={tone}>
      {state.stage === 'digitised' ? `Digitised · ${state.scans} scan${state.scans === 1 ? '' : 's'}` : label}
    </Badge>
  );
}

/**
 * The lines once submitted: their decision, and after approval the record each became, with ways to make records or
 * link a line to an existing record.
 *
 * @param {object} props
 * @param {object} props.a The accession.
 * @param {(lines: object[]) => void} props.onMake Opens the make-records dialog for the chosen lines.
 * @param {(line: object) => void} props.onLink Opens the link dialog for a line.
 * @returns {JSX.Element}
 */
function LinesView({ a, onMake, onLink }) {
  const { can } = useCan();
  const arranging = a.status === 'approved' && can('accessions.create');
  const open = a.lines.filter((l) => l.status === 'accepted' && !l.itemId);
  const [chosen, setChosen] = useState(new Set());
  // Only lines still open count: those just made into records drop out of the choice.
  const picked = open.filter((l) => chosen.has(l.id));
  const made = a.lines.filter((l) => l.itemId).length;
  const counts = a.digitisation?.counts || {};
  const summary = Object.entries(DIGITISATION_STAGE)
    .filter(([stage]) => counts[stage])
    .map(([stage, { label }]) => `${counts[stage]} ${label.toLowerCase()}`)
    .join(' · ');
  const toggle = (id) => {
    const next = new Set(chosen);
    next.has(id) ? next.delete(id) : next.add(id);
    setChosen(next);
  };
  return (
    <Card>
      <CardHeader
        title="What was received"
        description={
          <>
            {arranging
              ? 'Choose the accepted lines to make into records in a class, or add a line to a record already in the catalogue.'
              : `${a.counts.lines} line${a.counts.lines === 1 ? '' : 's'}`}
            {made > 0 && (
              <span className="mt-1 block">
                Digitisation: {summary || 'no records yet'} ·{' '}
                <Link to={`/staff/items?accessionId=${a.id}`} className="font-medium text-brand-700 hover:underline">
                  View these {made} record{made === 1 ? '' : 's'}
                </Link>
              </span>
            )}
          </>
        }
        actions={
          arranging &&
          open.length > 0 && (
            <span className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setChosen(picked.length === open.length ? new Set() : new Set(open.map((l) => l.id)))}
              >
                {picked.length === open.length ? 'Choose none' : 'Choose all'}
              </Button>
              <Button size="sm" icon={Plus} disabled={!picked.length} onClick={() => onMake(picked)}>
                Make {picked.length || ''} record{picked.length === 1 ? '' : 's'}
              </Button>
            </span>
          )
        }
      />
      {a.lines.length ? (
        <ul className="divide-y divide-line">
          {a.lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
              <span className="w-6 shrink-0">
                {arranging && l.status === 'accepted' && !l.itemId ? (
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-700"
                    checked={chosen.has(l.id)}
                    onChange={() => toggle(l.id)}
                    aria-label={`Choose line ${l.lineNumber}`}
                  />
                ) : (
                  <span className="text-xs text-ink-soft">{l.lineNumber}</span>
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{l.description}</p>
                <p className="text-xs text-ink-soft">
                  {[
                    l.boxNumber && `Box ${l.boxNumber}`,
                    l.formerReference && `their ref. ${l.formerReference}`,
                    l.dateRange,
                    l.quantity > 1 && `${l.quantity} vols`,
                    l.condition,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {l.item ? (
                <Link
                  to={`/staff/items/${l.item.id}`}
                  className="font-mono text-xs font-semibold text-brand-700 hover:underline"
                >
                  {l.item.archivalReference || l.item.referenceCode}
                </Link>
              ) : (
                arranging &&
                l.status === 'accepted' && (
                  <Button size="sm" variant="ghost" icon={Link2} onClick={() => onLink(l)}>
                    Add to a record
                  </Button>
                )
              )}
              {l.itemId && <DigitisationStage state={a.digitisation?.records?.[l.itemId]} />}
              {l.status !== 'pending' && <StatusBadge status={l.status} label={LINE_STATUS[l.status]} />}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No lines" />
      )}
    </Card>
  );
}

/**
 * The supporting documents, with an upload form while they can be added.
 *
 * @param {object} props
 * @param {object} props.a The accession.
 * @param {Array<object>} props.queryKey The query key to refresh.
 * @returns {JSX.Element}
 */
function Documents({ a, queryKey }) {
  const { can } = useCan();
  const [type, setType] = useState('transfer_letter');
  const upload = useApiMutation(
    (files) => {
      const fd = new FormData();
      [...files].forEach((f) => fd.append('files', f));
      fd.append('documentType', type);
      return api.post(`/accessions/${a.id}/documents`, fd).then((r) => r.data);
    },
    { success: (r) => `${r.data.length} document${r.data.length === 1 ? '' : 's'} added`, invalidate: [queryKey] },
  );
  const remove = useApiMutation((d) => del(`/accessions/${a.id}/documents/${d.id}`), {
    success: 'Document removed',
    invalidate: [queryKey],
  });
  const fetchDoc = async (d) => {
    try {
      await download(`/accessions/${a.id}/documents/${d.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  return (
    <Card>
      <CardHeader
        title="Supporting documents"
        description="The transfer letter, deed of gift, council minute or the depositor's own list. Checked for viruses when added."
      />
      {can('accessions.create') && a.status !== 'rejected' && (
        <div className="flex flex-wrap items-end gap-3 border-b border-line px-5 pb-4">
          <div className="w-56">
            <Field label="Kind of document">
              <Select value={type} onChange={(e) => setType(e.target.value)}>
                {Object.entries(DOCUMENT_TYPES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-semibold hover:bg-canvas">
            <Upload className="h-4 w-4" aria-hidden />
            {upload.isPending ? 'Adding…' : 'Choose files'}
            <input
              type="file"
              multiple
              className="sr-only"
              accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.docx,.xlsx"
              disabled={upload.isPending}
              onChange={(e) => {
                // Copy the files before clearing the input: clearing it empties the browser's live list.
                const files = [...e.target.files];
                e.target.value = '';
                if (files.length) upload.mutate(files);
              }}
            />
          </label>
          <span className="text-xs text-ink-soft">PDF, scans, Word or Excel; up to 50 MB each</span>
        </div>
      )}
      {a.documents.length ? (
        <ul className="divide-y divide-line">
          {a.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
              <Badge>{DOCUMENT_TYPES[d.documentType] || 'Document'}</Badge>
              <span className="min-w-0 flex-1 truncate font-medium">{d.originalFilename}</span>
              <span className="text-xs text-ink-soft">
                {fmtDate(d.createdAt)} · {d.uploadedBy?.fullName}
              </span>
              <Button size="sm" variant="ghost" icon={Download} onClick={() => fetchDoc(d)}>
                Download
              </Button>
              {a.editable && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Trash2}
                  loading={remove.isPending && remove.variables?.id === d.id}
                  onClick={() => remove.mutate(d)}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No documents yet" />
      )}
    </Card>
  );
}

/**
 * Makes records in a class from chosen lines.
 *
 * @param {object} props
 * @param {object} props.a The accession.
 * @param {object[]|null} props.lines The chosen lines, or null when closed.
 * @param {Array<object>} props.queryKey
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function MakeRecordsDialog({ a, lines, queryKey, onClose }) {
  const [v, setV] = useState({});
  const [openedFor, setOpenedFor] = useState(null);
  if (lines !== openedFor) {
    setOpenedFor(lines);
    setV({
      unitId: a.unitId || a.depositingBody?.unitId || '',
      classId: '',
      shelfId: '',
      itemType: 'file',
      accessLevel: '',
      numbered: true,
      numberFrom: '',
    });
  }
  const next = useApi(['next-reference', v.classId], v.classId ? `/units/classes/${v.classId}/next-reference` : null);
  const suggested = next.data?.data?.reference;
  const firstNumber = Number(v.numberFrom) || Number(suggested?.split('/').pop()) || null;
  const prefix = suggested ? suggested.slice(0, suggested.lastIndexOf('/') + 1) : '';
  const make = useApiMutation(
    () =>
      post(`/accessions/${a.id}/records`, {
        lineIds: lines.map((l) => l.id),
        unitId: v.unitId,
        classId: v.classId || null,
        shelfId: v.shelfId || null,
        itemType: v.itemType,
        accessLevel: v.accessLevel || undefined,
        numbered: v.numbered && Boolean(v.classId),
        numberFrom: v.numbered && v.numberFrom ? Number(v.numberFrom) : undefined,
      }),
    {
      success: (r) => `${r.data.length} record${r.data.length === 1 ? '' : 's'} made; describe them under Records`,
      invalidate: [queryKey, 'accessions', 'items'],
      onSuccess: onClose,
    },
  );
  return (
    <Dialog
      open={Boolean(lines)}
      onClose={onClose}
      size="lg"
      title={`Make ${lines?.length || ''} record${lines?.length === 1 ? '' : 's'}`}
      description="Each line becomes a record, registered with where it came from. Describe them afterwards and send them for approval as usual."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!v.unitId} loading={make.isPending} onClick={() => make.mutate()}>
            Make records
          </Button>
        </>
      }
    >
      {lines && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Record group" required>
              <UnitSelect value={v.unitId} onChange={(e) => setV({ ...v, unitId: e.target.value, classId: '' })} />
            </Field>
            <Field label="Class">
              <ClassSelect
                unitId={v.unitId}
                value={v.classId}
                onChange={(e) => setV({ ...v, classId: e.target.value })}
              />
            </Field>
            <Field label="Kind of record">
              <Select value={v.itemType} onChange={(e) => setV({ ...v, itemType: e.target.value })}>
                {Object.entries(ITEM_TYPES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Location">
              <ShelfSelect value={v.shelfId} onChange={(e) => setV({ ...v, shelfId: e.target.value })} />
            </Field>
            <Field label="Access" help="Left empty, the thirty-year rule decides">
              <Select
                value={v.accessLevel}
                onChange={(e) => setV({ ...v, accessLevel: e.target.value })}
                placeholder="By the thirty-year rule"
              >
                {Object.entries(ACCESS_LEVELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {v.classId && (
            <div className="rounded-lg border border-line p-4">
              <Checkbox
                checked={v.numbered}
                onChange={(e) => setV({ ...v, numbered: e.target.checked })}
                label="Give them references in the class now"
                description="In line order, numbered on from the last reference in the class."
              />
              {v.numbered && (
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <div className="w-36">
                    <Field label="First number">
                      <Input
                        type="number"
                        min={1}
                        value={v.numberFrom}
                        placeholder={suggested ? suggested.split('/').pop() : ''}
                        onChange={(e) => setV({ ...v, numberFrom: e.target.value })}
                      />
                    </Field>
                  </div>
                  {firstNumber && (
                    <p className="pb-2 font-mono text-sm">
                      {prefix}
                      {firstNumber}
                      {lines.length > 1 ? ` to ${prefix}${firstNumber + lines.length - 1}` : ''}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          <ul className="max-h-40 overflow-y-auto rounded-lg bg-canvas px-4 py-2 text-sm">
            {lines.map((l) => (
              <li key={l.id} className="truncate py-0.5">
                {l.lineNumber}. {l.description}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}

/**
 * Renders the accession.
 *
 * @returns {JSX.Element}
 */
export default function AccessionPage() {
  const { id } = useParams();
  const { can } = useCan();
  const [search, setSearch] = useSearchParams();
  const tab = search.get('tab') || 'details';
  const queryKey = ['accession', id];
  const { data, isLoading, error, refetch } = useApi(queryKey, `/accessions/${id}`);
  const [acting, setActing] = useState(null);
  const [note, setNote] = useState('');
  const [decisions, setDecisions] = useState({});
  const [quarantine, setQuarantine] = useState(null);
  const [making, setMaking] = useState(null);
  const [linking, setLinking] = useState(null);
  const invalidate = [queryKey, 'accessions', 'dashboard'];
  const act = useApiMutation(
    () =>
      post(`/accessions/${id}/actions`, {
        action: acting,
        note: note || undefined,
        decisions:
          acting === 'approve' ? Object.entries(decisions).map(([lineId, status]) => ({ lineId, status })) : undefined,
      }),
    {
      success: (r) => `${r.data.number}: ${ACCESSION_STATUS[r.data.status].toLowerCase()}`,
      invalidate,
      onSuccess: () => setActing(null),
    },
  );
  const quarantineMut = useApiMutation(
    () => post(`/accessions/${id}/quarantine`, { quarantine: quarantine.on, reason: quarantine.reason || undefined }),
    {
      success: (r) => (r.data.isQuarantined ? 'Put in quarantine' : 'Released from quarantine'),
      invalidate,
      onSuccess: () => setQuarantine(null),
    },
  );
  const link = useApiMutation(({ line, itemId }) => put(`/accessions/${id}/lines/${line.id}/record`, { itemId }), {
    success: 'Line added to the record',
    invalidate,
    onSuccess: () => setLinking(null),
  });

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const a = data.data;
  const source = a.depositingBody?.name || a.donorName;
  const showDecisionNote = a.decisionNote && ['queried', 'rejected', 'approved', 'closed'].includes(a.status);
  const start = (action) => {
    setNote('');
    setDecisions({});
    setActing(action);
  };
  const noteRequired = ['query', 'reject'].includes(acting);

  return (
    <div className="max-w-6xl">
      <PageHeader
        breadcrumbs={[{ label: 'Accessions', to: '/staff/accessions' }, { label: a.number }]}
        eyebrow={`${a.number} · ${ACCESSION_METHODS[a.method]}${source ? ` from ${source}` : ''}`}
        title={a.title}
        meta={
          <>
            <StatusBadge status={a.status} label={ACCESSION_STATUS[a.status]} />
            {a.isQuarantined && <Badge tone="red">In quarantine</Badge>}
            {a.receivedDate && <span className="text-xs text-ink-soft">Received {fmtDate(a.receivedDate)}</span>}
          </>
        }
        actions={
          <>
            {['approved', 'closed'].includes(a.status) && (
              <Button variant="ghost" size="sm" icon={Printer} to={`/staff/accessions/${a.id}/receipt`}>
                Acknowledgement
              </Button>
            )}
            {!['rejected', 'closed'].includes(a.status) && can('accessions.approve') && (
              <Button
                variant="ghost"
                size="sm"
                icon={a.isQuarantined ? ShieldCheck : ShieldAlert}
                onClick={() => setQuarantine({ on: !a.isQuarantined, reason: '' })}
              >
                {a.isQuarantined ? 'Release from quarantine' : 'Quarantine'}
              </Button>
            )}
            {a.actions.map((x) => (
              <Button
                key={x}
                size="sm"
                variant={ACCESSION_ACTIONS[x].tone}
                disabled={x === 'submit' && a.missing.length > 0}
                title={x === 'submit' && a.missing.length ? 'Fill in what is missing first' : undefined}
                onClick={() => start(x)}
              >
                {ACCESSION_ACTIONS[x].label}
              </Button>
            ))}
          </>
        }
      />

      {a.isQuarantined && (
        <Alert tone="danger" icon={ShieldAlert} className="mb-4" title="In quarantine">
          {a.quarantineReason} It cannot be approved until it is released.
        </Alert>
      )}
      {showDecisionNote && (
        <Alert
          tone={a.status === 'queried' ? 'warning' : a.status === 'rejected' ? 'danger' : 'info'}
          className="mb-4"
          title={a.status === 'queried' ? 'Queried back' : a.status === 'rejected' ? 'Rejected' : 'Note on approval'}
        >
          {a.decisionNote} ({a.decidedBy?.fullName}, {fmtDateTime(a.decidedAt)})
        </Alert>
      )}
      {a.editable && a.missing.length > 0 && (
        <Alert tone="info" icon={AlertTriangle} className="mb-4" title="Needed before it can be submitted">
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {a.missing.map((m) => (
              <li key={m.key}>
                <span className="font-semibold">{m.label}:</span> {m.hint}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {a.status === 'approved' && (
        <Alert tone="brand" className="mb-4" title="Approved: make the records">
          {a.counts.arranged} of {a.counts.accepted} accepted line{a.counts.accepted === 1 ? '' : 's'} made into
          records. {a.counts.unarranged ? 'Choose the rest under Lines.' : 'Every line is accounted for; close it.'}
        </Alert>
      )}

      <Tabs
        className="mb-4"
        value={tab}
        onChange={(t) => setSearch({ tab: t }, { replace: true })}
        tabs={[
          { value: 'details', label: 'Details' },
          { value: 'lines', label: 'Lines', count: a.counts.lines },
          { value: 'documents', label: 'Documents', count: a.documents.length },
        ]}
      />
      {tab === 'details' && (a.editable ? <DetailsForm a={a} queryKey={queryKey} /> : <DetailsView a={a} />)}
      {tab === 'lines' &&
        (a.editable ? (
          <LinesEditor a={a} queryKey={queryKey} />
        ) : (
          <LinesView a={a} onMake={setMaking} onLink={setLinking} />
        ))}
      {tab === 'documents' && <Documents a={a} queryKey={queryKey} />}

      <Dialog
        open={Boolean(acting)}
        onClose={() => setActing(null)}
        size={acting === 'approve' ? 'lg' : 'md'}
        title={acting ? `${ACCESSION_ACTIONS[acting].label}: ${a.number}` : ''}
        description={
          acting === 'approve'
            ? 'Untick any line not taken into custody. The rest are accepted.'
            : acting === 'submit'
              ? 'The Senior Archivist is told it is waiting.'
              : acting === 'close'
                ? 'Every accepted line has been made into a record or added to one.'
                : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setActing(null)}>
              Cancel
            </Button>
            <Button
              variant={acting ? ACCESSION_ACTIONS[acting].tone : 'primary'}
              disabled={noteRequired && note.trim().length < 3}
              loading={act.isPending}
              onClick={() => act.mutate()}
            >
              {acting ? ACCESSION_ACTIONS[acting].label : ''}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {acting === 'approve' && (
            <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {a.lines.map((l) => (
                <li key={l.id} className="px-3 py-2">
                  <Checkbox
                    checked={(decisions[l.id] || 'accepted') === 'accepted'}
                    onChange={(e) => setDecisions({ ...decisions, [l.id]: e.target.checked ? 'accepted' : 'rejected' })}
                    label={`${l.lineNumber}. ${l.description}`}
                    description={[l.boxNumber && `Box ${l.boxNumber}`, l.dateRange, l.condition]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                </li>
              ))}
            </ul>
          )}
          {acting && acting !== 'submit' && acting !== 'close' && (
            <Field
              label={acting === 'query' ? 'What needs putting right' : acting === 'reject' ? 'Why' : 'Note'}
              required={noteRequired}
            >
              <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
            </Field>
          )}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(quarantine)}
        onClose={() => setQuarantine(null)}
        title={quarantine?.on ? 'Put in quarantine' : 'Release from quarantine'}
        description={
          quarantine?.on
            ? 'Keep the material apart (mould, insects, damp) until it has been treated. It cannot be approved meanwhile.'
            : 'The material has been treated and can join the rest.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setQuarantine(null)}>
              Cancel
            </Button>
            <Button
              variant={quarantine?.on ? 'danger' : 'primary'}
              disabled={quarantine?.on && (quarantine.reason || '').trim().length < 3}
              loading={quarantineMut.isPending}
              onClick={() => quarantineMut.mutate()}
            >
              {quarantine?.on ? 'Quarantine' : 'Release'}
            </Button>
          </>
        }
      >
        <Field label={quarantine?.on ? 'Why' : 'Note'} required={quarantine?.on}>
          <Textarea
            rows={3}
            value={quarantine?.reason || ''}
            onChange={(e) => setQuarantine({ ...quarantine, reason: e.target.value })}
            maxLength={1000}
          />
        </Field>
      </Dialog>

      <MakeRecordsDialog a={a} lines={making} queryKey={queryKey} onClose={() => setMaking(null)} />
      <Dialog
        open={Boolean(linking)}
        onClose={() => setLinking(null)}
        title="Add the line to a record"
        description={linking ? `${linking.lineNumber}. ${linking.description}` : ''}
      >
        <RecordPicker url="/items" onPick={(item) => link.mutate({ line: linking, itemId: item.id })} />
      </Dialog>
    </div>
  );
}
