/**
 * The missing and misplaced register: every record that could not be found where it should be, from stocktakes, the
 * search-room desk and staff reports. An open entry is closed when the record is found (or put back in its place);
 * only the Senior Archivist can write a record off as lost. Either can be reopened.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, SearchX } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  MetaList,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { RecordPicker } from '../searchroom/SearcherParts.jsx';
import { ReportMissingDialog } from './ItemSafeguarding.jsx';
import { MISSING_KINDS, MISSING_SOURCES, MISSING_STATUS } from './labels.js';

const ACTIONS = {
  found: { path: 'found', label: 'Found', title: 'The record has been found', note: 'Where and how it was found' },
  write_off: {
    path: 'write-off',
    label: 'Write off',
    title: 'Write the record off as lost',
    note: 'Why it is considered lost, and who authorised it',
  },
  reopen: { path: 'reopen', label: 'Reopen', title: 'Reopen the entry', note: 'Why it is being reopened' },
};

/**
 * One register entry, with the actions open to the user.
 *
 * @param {object} props
 * @param {object|null} props.entry The entry, or null when closed.
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function EntryDialog({ entry, onClose }) {
  const { can } = useCan();
  const [action, setAction] = useState(null);
  const [note, setNote] = useState('');
  const [foundAt, setFoundAt] = useState('');
  const act = useApiMutation(
    () => post(`/safeguarding/missing/${entry.id}/${ACTIONS[action].path}`, { note, foundAt: foundAt || undefined }),
    {
      success: 'Register updated',
      invalidate: ['missing', 'safeguarding'],
      onSuccess: () => {
        setAction(null);
        onClose();
      },
    },
  );
  const allowed = entry
    ? entry.status === 'open'
      ? [can('stock.audit') && 'found', can('items.withdraw') && 'write_off'].filter(Boolean)
      : can('stock.audit')
        ? ['reopen']
        : []
    : [];
  const e = entry;
  return (
    <Dialog
      open={Boolean(entry)}
      onClose={() => {
        setAction(null);
        onClose();
      }}
      size="lg"
      title={e ? `${e.number}: ${MISSING_KINDS[e.kind]}` : ''}
      description={e?.item ? `${e.item.archivalReference || e.item.referenceCode} ${e.item.title}` : ''}
      footer={
        action ? (
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Back
            </Button>
            <Button
              variant={action === 'write_off' ? 'danger' : 'primary'}
              loading={act.isPending}
              disabled={note.trim().length < 3}
              onClick={() => act.mutate()}
            >
              {ACTIONS[action].label}
            </Button>
          </>
        ) : (
          <>
            {e?.item && (
              <Button variant="ghost" to={`/staff/items/${e.item.id}?tab=safeguarding`} className="mr-auto">
                Open the record
              </Button>
            )}
            {allowed.map((a) => (
              <Button
                key={a}
                variant={a === 'write_off' ? 'danger' : a === 'found' ? 'primary' : 'secondary'}
                onClick={() => {
                  setNote('');
                  setFoundAt('');
                  setAction(a);
                }}
              >
                {ACTIONS[a].label}
              </Button>
            ))}
          </>
        )
      }
    >
      {e && !action && (
        <MetaList
          items={[
            { label: 'Status', value: <StatusBadge status={e.status} label={MISSING_STATUS[e.status]} /> },
            { label: 'Found by', value: MISSING_SOURCES[e.source] + (e.stocktake ? ` ${e.stocktake.number}` : '') },
            { label: 'Reported', value: `${fmtDateTime(e.reportedAt)} by ${e.reportedBy?.fullName || '—'}` },
            { label: 'Usual location', value: e.item?.shelf?.name },
            { label: 'What happened', value: e.details, wide: true },
            { label: 'Last seen', value: e.lastSeen },
            { label: 'Where it is now', value: e.foundAt },
            {
              label: e.status === 'written_off' ? 'Written off' : 'Closed',
              value: e.resolvedAt ? `${fmtDateTime(e.resolvedAt)} by ${e.resolvedBy?.fullName}` : null,
            },
            { label: 'How', value: e.resolution, wide: true },
          ]}
        />
      )}
      {action && (
        <div className="space-y-4">
          <p className="font-semibold">{ACTIONS[action].title}</p>
          <Field label={ACTIONS[action].note} required>
            <Textarea rows={3} value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={2000} autoFocus />
          </Field>
          {action === 'found' && (
            <Field label="Where it is now" help="Leave empty if it is back in its usual place">
              <Input value={foundAt} onChange={(ev) => setFoundAt(ev.target.value)} maxLength={500} />
            </Field>
          )}
        </div>
      )}
    </Dialog>
  );
}

/**
 * Renders the register.
 *
 * @returns {JSX.Element}
 */
export default function MissingPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'open';
  const q = params.get('q') || '';
  const page = Number(params.get('page') || 1);
  const [choosing, setChoosing] = useState(false);
  const [reporting, setReporting] = useState(null);
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v === '' || v === null ? next.delete(k) : next.set(k, v);
    setParams(next, { replace: true });
  };
  const { data, isLoading, error, refetch } = useApi('missing', '/safeguarding/missing', {
    status: status === 'all' ? '' : status,
    q,
    page,
    pageSize: 25,
  });
  const openId = params.get('open');
  const one = useApi(['missing', openId], openId ? `/safeguarding/missing/${openId}` : null);
  const entry = openId ? one.data?.data || null : null;
  const columns = [
    {
      id: 'number',
      header: 'Entry',
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.number}</span>,
    },
    {
      id: 'record',
      header: 'Record',
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-mono text-xs font-semibold">
            {row.original.item?.archivalReference || row.original.item?.referenceCode}
          </p>
          <p className="truncate">{row.original.item?.title}</p>
        </div>
      ),
    },
    { id: 'kind', header: 'Kind', cell: ({ row }) => MISSING_KINDS[row.original.kind] },
    {
      id: 'source',
      header: 'Found by',
      cell: ({ row }) => (
        <span>
          {MISSING_SOURCES[row.original.source]}
          {row.original.stocktake && (
            <Link
              className="ml-1 text-brand-700 hover:underline"
              to={`/staff/stocktakes/${row.original.stocktake.id}`}
              onClick={(ev) => ev.stopPropagation()}
            >
              {row.original.stocktake.number}
            </Link>
          )}
        </span>
      ),
    },
    { id: 'reported', header: 'Reported', cell: ({ row }) => fmtDate(row.original.reportedAt) },
    {
      id: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} label={MISSING_STATUS[row.original.status]} />,
    },
  ];
  return (
    <div>
      <PageHeader
        title="Missing register"
        description="Records not found where they should be. A record with an open entry cannot be asked for."
        actions={
          <Button icon={AlertTriangle} variant="danger" onClick={() => setChoosing(true)}>
            Report a record
          </Button>
        }
      />
      <Tabs
        className="mb-4"
        value={status}
        onChange={(v) => set({ status: v, page: '' })}
        tabs={[
          { value: 'open', label: 'Open' },
          { value: 'found', label: 'Found' },
          { value: 'written_off', label: 'Written off' },
          { value: 'all', label: 'All' },
        ]}
      />
      <DataTable
        id="missing"
        columns={columns}
        data={data?.data}
        total={data?.meta?.total}
        page={page}
        pageSize={25}
        onChange={(p) => set({ page: p.page ? String(p.page) : '' })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        onRowClick={(r) => set({ open: r.id })}
        toolbar={<SearchInput value={q} onChange={(v) => set({ q: v, page: '' })} placeholder="Reference or title" />}
        empty={
          <EmptyState
            icon={SearchX}
            title={status === 'open' ? 'No open entries' : 'Nothing here'}
            description={status === 'open' ? 'Every record reported missing has been accounted for.' : ''}
          />
        }
      />
      <EntryDialog entry={entry} onClose={() => set({ open: '' })} />
      <Dialog
        open={choosing}
        onClose={() => setChoosing(false)}
        title="Report a record"
        description="Find the record first."
      >
        <RecordPicker
          url="/items"
          onPick={(item) => {
            setChoosing(false);
            setReporting(item);
          }}
        />
      </Dialog>
      <ReportMissingDialog item={reporting} onClose={() => setReporting(null)} />
    </div>
  );
}
