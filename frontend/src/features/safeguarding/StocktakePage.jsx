/**
 * One stocktake: the list of records that should be there, each marked present, missing or found elsewhere as the
 * checker goes along the shelves, with its condition when worth noting. Records found that belong somewhere else are
 * added by their reference. Once every record is checked (the rest can be marked present in one go), completing the
 * stocktake puts the missing and misplaced records into the register.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, CheckCheck, MapPin, Plus, X } from 'lucide-react';
import { useApi, useApiMutation, post, patch } from '../../lib/query.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  ErrorState,
  Field,
  Input,
  PageLoader,
  Select,
  StatusBadge,
  Tabs,
  cn,
} from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { CONDITIONS } from '../searchroom/labels.js';
import { STOCKTAKE_STATUS } from './labels.js';

/**
 * One record on the list, with buttons for what was found.
 *
 * @param {object} props
 * @param {object} props.e The entry.
 * @param {boolean} props.editable The stocktake is in progress.
 * @param {(body: object) => void} props.onCheck Records the result.
 * @param {(e: object) => void} props.onElsewhere Asks where it was found.
 * @returns {JSX.Element}
 */
function EntryRow({ e, editable, onCheck, onElsewhere }) {
  const btn = (result, label, Icon, active) => (
    <button
      type="button"
      disabled={!editable}
      aria-pressed={e.result === result}
      onClick={() => (result === 'elsewhere' ? onElsewhere(e) : onCheck({ result }))}
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold disabled:cursor-default',
        e.result === result ? active : 'border-line text-ink-soft hover:bg-canvas',
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </button>
  );
  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5 text-sm',
        e.result === 'pending' && 'bg-amber-50/40',
      )}
    >
      <span className="w-32 shrink-0 font-mono text-xs font-semibold">
        <Link className="hover:underline" to={`/staff/items/${e.itemId}?tab=safeguarding`}>
          {e.item?.archivalReference || e.item?.referenceCode}
        </Link>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{e.item?.title}</span>
        {(e.foundAt || e.note) && (
          <span className="block text-xs text-ink-soft">{[e.foundAt, e.note].filter(Boolean).join(' · ')}</span>
        )}
      </span>
      {e.expected ? (
        <span className="flex gap-1">
          {btn('present', 'Present', Check, 'border-emerald-600 bg-emerald-50 text-emerald-800')}
          {btn('missing', 'Missing', X, 'border-red-600 bg-red-50 text-red-800')}
          {btn('elsewhere', 'Elsewhere', MapPin, 'border-amber-600 bg-amber-50 text-amber-800')}
        </span>
      ) : (
        <StatusBadge status="unexpected" label={`Belongs at ${e.item?.shelf?.name || 'another location'}`} />
      )}
      <div className="w-36 shrink-0">
        <Select
          aria-label="Condition"
          className="h-8 w-32 text-xs"
          disabled={!editable || e.result === 'missing'}
          value={e.condition || ''}
          onChange={(ev) => onCheck({ result: e.result, condition: ev.target.value || null })}
        >
          <option value="">Condition…</option>
          {Object.entries(CONDITIONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </div>
    </li>
  );
}

/**
 * Renders the stocktake.
 *
 * @returns {JSX.Element}
 */
export default function StocktakePage() {
  const { id } = useParams();
  const key = ['stocktake', id];
  const { data, isLoading, error, refetch } = useApi(key, `/safeguarding/stocktakes/${id}`);
  const [filter, setFilter] = useState('all');
  const [elsewhere, setElsewhere] = useState(null);
  const [foundAt, setFoundAt] = useState('');
  const [reference, setReference] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [reason, setReason] = useState('');
  const inv = [key, 'stocktakes', 'missing'];
  const check = useApiMutation(
    ({ entryId, body }) => patch(`/safeguarding/stocktakes/${id}/entries/${entryId}`, body),
    {
      invalidate: [key],
      onSuccess: () => setElsewhere(null),
    },
  );
  const add = useApiMutation(() => post(`/safeguarding/stocktakes/${id}/entries`, { reference }), {
    success: 'Added: it belongs elsewhere',
    invalidate: [key],
    onSuccess: () => setReference(''),
  });
  const run = useApiMutation(
    (path) => post(`/safeguarding/stocktakes/${id}/${path}`, path === 'cancel' ? { reason } : {}),
    {
      success: (r, path) =>
        path === 'mark-present'
          ? `${r.data.marked} marked present`
          : path === 'complete'
            ? 'Stocktake completed: differences are in the missing register'
            : 'Stocktake cancelled',
      invalidate: inv,
      onSuccess: () => setConfirm(null),
    },
  );

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const st = data.data;
  const c = st.counts;
  const editable = st.status === 'in_progress';
  const shown = st.entries.filter((e) =>
    filter === 'all'
      ? true
      : filter === 'pending'
        ? e.result === 'pending'
        : !['pending', 'present'].includes(e.result),
  );
  const scope = st.recordClass
    ? `Class ${st.unit?.code || ''}/${st.recordClass.code}`
    : st.unit
      ? `Record group ${st.unit.code}`
      : st.shelf
        ? `Location ${st.shelf.name}`
        : '';

  return (
    <div className="max-w-6xl">
      <PageHeader
        breadcrumbs={[{ label: 'Stocktaking', to: '/staff/stocktakes' }, { label: st.number }]}
        eyebrow={`${st.number} · ${scope}`}
        title={st.title}
        meta={<StatusBadge status={st.status} label={STOCKTAKE_STATUS[st.status]} />}
        actions={
          editable && (
            <>
              <Button variant="ghost" onClick={() => setConfirm('cancel')}>
                Cancel stocktake
              </Button>
              {c.pending > 0 && (
                <Button variant="secondary" icon={CheckCheck} onClick={() => setConfirm('mark-present')}>
                  Mark the rest present
                </Button>
              )}
              <Button disabled={c.pending > 0} onClick={() => setConfirm('complete')}>
                Complete
              </Button>
            </>
          )
        }
      />

      <p className="mb-4 text-sm text-ink-soft">
        Started {fmtDateTime(st.startedAt)} by {st.startedBy?.fullName}
        {st.completedAt ? ` · finished ${fmtDate(st.completedAt)} by ${st.completedBy?.fullName}` : ''}
      </p>
      {st.notes && <Alert className="mb-4">{st.notes}</Alert>}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ['To check', c.pending],
          ['Present', c.present],
          ['Missing', c.missing],
          ['Found elsewhere', c.elsewhere],
          ['Belongs elsewhere', c.unexpected],
        ].map(([label, n]) => (
          <Card key={label} className="px-4 py-3">
            <p className="text-xs font-semibold text-ink-soft uppercase">{label}</p>
            <p className="mt-1 text-2xl font-extrabold">{n}</p>
          </Card>
        ))}
      </div>

      {editable && (
        <Card className="mb-5 p-4">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              add.mutate();
            }}
          >
            <Field label="Found a record that belongs elsewhere?" className="min-w-64 flex-1">
              <Input
                value={reference}
                onChange={(ev) => setReference(ev.target.value)}
                placeholder="Its reference, for example MAG 2/1/23"
                maxLength={60}
              />
            </Field>
            <Button
              type="submit"
              variant="secondary"
              icon={Plus}
              disabled={reference.trim().length < 3}
              loading={add.isPending}
            >
              Add it
            </Button>
          </form>
        </Card>
      )}

      <Tabs
        className="mb-3"
        value={filter}
        onChange={setFilter}
        tabs={[
          { value: 'all', label: 'All', count: c.total },
          { value: 'pending', label: 'To check', count: c.pending },
          { value: 'exceptions', label: 'Differences', count: c.missing + c.elsewhere + c.unexpected },
        ]}
      />
      <Card>
        <ul className="divide-y divide-line">
          {shown.map((e) => (
            <EntryRow
              key={e.id}
              e={e}
              editable={editable}
              onCheck={(body) => check.mutate({ entryId: e.id, body })}
              onElsewhere={(entry) => {
                setFoundAt(entry.foundAt || '');
                setElsewhere(entry);
              }}
            />
          ))}
          {!shown.length && <li className="px-5 py-6 text-center text-sm text-ink-soft">Nothing here.</li>}
        </ul>
      </Card>

      <Dialog
        open={Boolean(elsewhere)}
        onClose={() => setElsewhere(null)}
        title="Found in the wrong place"
        description={elsewhere ? `${elsewhere.item?.archivalReference} ${elsewhere.item?.title}` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setElsewhere(null)}>
              Cancel
            </Button>
            <Button
              disabled={foundAt.trim().length < 2}
              loading={check.isPending}
              onClick={() => check.mutate({ entryId: elsewhere.id, body: { result: 'elsewhere', foundAt } })}
            >
              Save
            </Button>
          </>
        }
      >
        <Field label="Where was it?" required help="For example: next box along, or on shelf 4">
          <Input value={foundAt} onChange={(ev) => setFoundAt(ev.target.value)} maxLength={500} autoFocus />
        </Field>
      </Dialog>

      <ConfirmDialog
        open={confirm === 'mark-present' || confirm === 'complete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => run.mutate(confirm)}
        loading={run.isPending}
        title={confirm === 'complete' ? 'Complete the stocktake?' : `Mark ${c.pending} records present?`}
        description={
          confirm === 'complete'
            ? `${c.missing} missing and ${c.elsewhere + c.unexpected} misplaced records will go into the missing register, and the conditions noted will be recorded. The stocktake cannot be changed afterwards.`
            : 'Use this once you have marked every record that is not in its place.'
        }
        confirmLabel={confirm === 'complete' ? 'Complete' : 'Mark present'}
      />
      <Dialog
        open={confirm === 'cancel'}
        onClose={() => setConfirm(null)}
        title="Cancel this stocktake"
        description="Nothing is recorded in the register."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={run.isPending}
              onClick={() => run.mutate('cancel')}
            >
              Cancel stocktake
            </Button>
          </>
        }
      >
        <Field label="Reason" required>
          <Input value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={1000} />
        </Field>
      </Dialog>
    </div>
  );
}
