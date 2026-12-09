/**
 * Pieces shared by the search-room pages: the searcher application form (used by searchers applying online and by
 * staff registering a walk-in), a picker that finds an approved searcher, a picker that finds a record, and the
 * dialog that asks for a record's condition when it is issued or returned at the desk.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useInstitution } from '../../store/institution.js';
import { Button, Dialog, Field, Input, Select, Textarea } from '../../components/ui/index.js';
import { CONDITIONS, ID_TYPES, SEARCHER_CATEGORIES, cedis, ticketFee } from './labels.js';

export const EMPTY_PROFILE = {
  category: 'ghanaian',
  nationality: 'Ghanaian',
  idType: 'ghana_card',
  idNumber: '',
  institution: '',
  phone: '',
  address: '',
  purpose: '',
};

/**
 * The application fields with the values stored for a searcher, ready for the form.
 *
 * @param {object|null} p The searcher's profile.
 * @returns {object}
 */
export const profileValues = (p) =>
  p ? Object.fromEntries(Object.keys(EMPTY_PROFILE).map((k) => [k, p[k] ?? ''])) : { ...EMPTY_PROFILE };

/**
 * The searcher application fields: category (which sets the fees), nationality, identity document, contact details
 * and the purpose of the research.
 *
 * @param {object} props
 * @param {object} props.values Field values.
 * @param {(values: object) => void} props.onChange Called with the new values.
 * @param {Record<string, string>} [props.errors] Field errors from the server.
 * @returns {JSX.Element}
 */
export function ProfileFields({ values, onChange, errors = {} }) {
  const { fees } = useInstitution();
  const bind = (k) => ({
    value: values[k],
    onChange: (e) => onChange({ ...values, [k]: e.target.value }),
    invalid: Boolean(errors[k]),
  });
  const ticket = ticketFee(fees, 'ticket', values.category);
  const pass = ticketFee(fees, 'pass', values.category);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field
        label="Category"
        required
        error={errors.category}
        help={
          ticket !== null
            ? `Searcher's Ticket ${cedis(ticket)} a year, or Temporary Visitor's Pass ${cedis(pass)} a day`
            : undefined
        }
      >
        <Select {...bind('category')}>
          {Object.entries(SEARCHER_CATEGORIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Nationality" required error={errors.nationality}>
        <Input {...bind('nationality')} maxLength={120} />
      </Field>
      <Field label="Identity document" required error={errors.idType}>
        <Select {...bind('idType')}>
          {Object.entries(ID_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Document number" required error={errors.idNumber} help="Shown at the desk on your first visit">
        <Input {...bind('idNumber')} maxLength={120} />
      </Field>
      <Field label="Phone" required error={errors.phone}>
        <Input {...bind('phone')} type="tel" maxLength={40} placeholder="024 000 0000" />
      </Field>
      <Field label="Institution" error={errors.institution} help="University, employer or traditional office">
        <Input {...bind('institution')} maxLength={255} />
      </Field>
      <Field label="Address" error={errors.address} className="sm:col-span-2">
        <Input {...bind('address')} maxLength={500} />
      </Field>
      <Field
        label="Purpose of research"
        required
        error={errors.purpose}
        className="sm:col-span-2"
        help="A few sentences about your topic and the records you hope to consult"
      >
        <Textarea {...bind('purpose')} rows={3} maxLength={2000} />
      </Field>
    </div>
  );
}

/** True when the required application fields are filled in. */
export const profileReady = (v) =>
  ['nationality', 'idNumber', 'phone'].every((k) => String(v[k] || '').trim()) && String(v.purpose).trim().length >= 3;

/**
 * A search box that finds searchers by name, email, phone or ID number, and calls back with the one chosen.
 *
 * @param {object} props
 * @param {(searcher: object) => void} props.onPick Called with the searcher chosen.
 * @param {string} [props.status='approved'] Only searchers with this application status.
 * @param {string} [props.placeholder]
 * @returns {JSX.Element}
 */
export function SearcherPicker({ onPick, status = 'approved', placeholder = 'Find a searcher by name, phone or ID' }) {
  const [q, setQ] = useState('');
  const term = useDebounce(q, 300);
  const results = useQuery({
    queryKey: ['searcher-picker', term, status],
    queryFn: () =>
      api.get('/searchroom/searchers', { params: { q: term, status, pageSize: 8 } }).then((r) => r.data.data),
    enabled: term.trim().length >= 2,
  });
  return (
    <div>
      <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      {results.data && (
        <ul className="mt-1 divide-y divide-line rounded-lg border border-line bg-white">
          {results.data.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-canvas"
                onClick={() => {
                  onPick(s);
                  setQ('');
                }}
              >
                <Plus className="h-4 w-4 shrink-0 text-brand-700" />
                <span className="min-w-0 flex-1 truncate font-semibold">{s.fullName}</span>
                <span className="text-xs text-ink-soft">{s.searcherProfile?.phone}</span>
              </button>
            </li>
          ))}
          {results.data.length === 0 && (
            <li className="px-3 py-2 text-sm text-ink-soft">No approved searcher found.</li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * A search box that finds records in the finding aids by reference or title.
 *
 * @param {object} props
 * @param {(item: object) => void} props.onPick Called with the record chosen.
 * @param {string} [props.url='/public/items'] Where to search: the finding aids, or "/items" for every record (staff).
 * @returns {JSX.Element}
 */
export function RecordPicker({ onPick, url = '/public/items' }) {
  const [q, setQ] = useState('');
  const term = useDebounce(q, 300);
  const results = useQuery({
    queryKey: ['record-picker', url, term],
    queryFn: () => api.get(url, { params: { q: term, pageSize: 8 } }).then((r) => r.data.data),
    enabled: term.trim().length >= 2,
  });
  return (
    <div>
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Find a record by reference (MAG 1/6/23) or title"
      />
      {results.data && (
        <ul className="mt-1 divide-y divide-line rounded-lg border border-line bg-white">
          {results.data.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-canvas"
                onClick={() => {
                  onPick(r);
                  setQ('');
                }}
              >
                <Plus className="h-4 w-4 shrink-0 text-brand-700" />
                <span className="w-28 shrink-0 font-mono text-xs">{r.archivalReference || r.referenceCode}</span>
                <span className="min-w-0 flex-1 truncate">{r.title}</span>
              </button>
            </li>
          ))}
          {results.data.length === 0 && <li className="px-3 py-2 text-sm text-ink-soft">No records found.</li>}
        </ul>
      )}
    </div>
  );
}

/**
 * The record's reference and title, one line.
 *
 * @param {object} props
 * @param {object} props.item The record.
 * @returns {JSX.Element}
 */
export function RecordLabel({ item }) {
  if (!item) return <span className="text-ink-soft">—</span>;
  return (
    <span className="min-w-0">
      <span className="mr-2 font-mono text-xs font-semibold">{item.archivalReference || item.referenceCode}</span>
      <span>{item.title}</span>
    </span>
  );
}

/**
 * Asks for the record's condition (and an optional note) when it is handed to a searcher or comes back.
 *
 * @param {object} props
 * @param {{ production: object, action: 'issue'|'return' }|null} props.target What is being done, or null when closed.
 * @param {(body: { condition: string, notes?: string }) => void} props.onConfirm Called with the condition.
 * @param {() => void} props.onClose Closes the dialog.
 * @param {boolean} [props.busy]
 * @returns {JSX.Element}
 */
export function ConditionDialog({ target, onConfirm, onClose, busy }) {
  const [condition, setCondition] = useState('good');
  const [notes, setNotes] = useState('');
  const [openedFor, setOpenedFor] = useState(null);
  if (target !== openedFor) {
    setOpenedFor(target);
    setCondition(target?.production?.conditionOut || 'good');
    setNotes('');
  }
  const issuing = target?.action === 'issue';
  const worse =
    !issuing && target && ['damaged', 'poor'].includes(condition) && target.production.conditionOut !== condition;
  return (
    <Dialog
      open={Boolean(target)}
      onClose={onClose}
      title={issuing ? 'Hand the record to the searcher' : 'Take the record back'}
      description={
        target ? `${target.production.item?.archivalReference || ''} ${target.production.item?.title || ''}` : ''
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={worse && !notes.trim()}
            onClick={() => onConfirm({ condition, notes: notes.trim() || undefined })}
          >
            {issuing ? 'Issue' : 'Returned'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Condition" help={issuing ? 'As it leaves the desk' : 'As it comes back'}>
          <div className="flex flex-wrap gap-2">
            {Object.entries(CONDITIONS).map(([k, v]) => (
              <button
                key={k}
                type="button"
                onClick={() => setCondition(k)}
                aria-pressed={condition === k}
                className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${condition === k ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line hover:bg-canvas'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </Field>
        {!issuing && target?.production?.conditionOut && (
          <p className="text-sm text-ink-soft">Issued in {CONDITIONS[target.production.conditionOut]} condition.</p>
        )}
        <Field
          label="Note"
          required={worse}
          help={worse ? 'Describe the damage; the Archivist is told at once' : undefined}
        >
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </Field>
      </div>
    </Dialog>
  );
}
