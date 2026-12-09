/**
 * The accessions: every transfer, donation, deposit and purchase received, by stage, with a form to record a new one.
 * Recording starts with what arrived and from whom; the rest (authority, extent, condition, the lines received and
 * the supporting documents) is filled in on the accession's page before it is submitted.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Landmark, PackageOpen, Plus } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  StatusBadge,
  Tabs,
} from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { todayGh } from '../searchroom/labels.js';
import { ACCESSION_METHODS, ACCESSION_METHOD_HELP, ACCESSION_STATUS } from './labels.js';

/**
 * The depositing bodies, for choosing where an accession came from.
 *
 * @returns {object[]}
 */
export function useBodies() {
  return useApi(['depositing-bodies'], '/accessions/bodies').data?.data || [];
}

/**
 * Records a new accession as a draft and opens it.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function RecordDialog({ open, onClose }) {
  const navigate = useNavigate();
  const bodies = useBodies();
  const [v, setV] = useState({ method: 'transfer', depositingBodyId: '', donorName: '', title: '', receivedDate: '' });
  const [errors, setErrors] = useState({});
  const fromList = v.method !== 'donation' || v.depositingBodyId;
  const create = useApiMutation(
    () =>
      post('/accessions', {
        ...v,
        receivedDate: v.receivedDate || todayGh(),
        depositingBodyId: v.depositingBodyId || null,
        donorName: v.depositingBodyId ? null : v.donorName,
      }),
    {
      success: (r) => `${r.data.number} recorded as a draft`,
      invalidate: ['accessions'],
      onSuccess: (r) => navigate(`/staff/accessions/${r.data.id}`),
      onError: (err) => setErrors(fieldErrors(err)),
    },
  );
  const ready = v.title.trim().length > 2 && (v.depositingBodyId || v.donorName.trim().length > 2);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Record an accession"
      description="What arrived and from whom. The details, lines and documents are added next."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ready} loading={create.isPending} onClick={() => create.mutate()}>
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="How it came">
          {Object.entries(ACCESSION_METHODS).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={v.method === k}
              onClick={() => setV({ ...v, method: k })}
              className={`rounded-lg border p-2.5 text-left text-sm ${v.method === k ? 'border-brand-600 bg-brand-50' : 'border-line hover:bg-canvas'}`}
            >
              <span className="block font-semibold">{label}</span>
              <span className="text-xs text-ink-soft">{ACCESSION_METHOD_HELP[k]}</span>
            </button>
          ))}
        </div>
        <Field
          label="Received from"
          required
          error={errors.depositingBodyId}
          help={
            <>
              Not on the list?{' '}
              <Link className="font-semibold underline" to="/staff/accessions/bodies">
                Add a depositing body
              </Link>
              {v.method !== 'transfer' ? ', or name the donor below.' : '.'}
            </>
          }
        >
          <Select
            value={v.depositingBodyId}
            onChange={(e) => setV({ ...v, depositingBodyId: e.target.value })}
            placeholder={v.method === 'transfer' ? 'Choose the council or office' : 'A donor not on the list'}
          >
            {bodies.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        {!v.depositingBodyId && v.method !== 'transfer' && (
          <Field label="Donor or depositor" required error={errors.donorName}>
            <Input
              value={v.donorName}
              onChange={(e) => setV({ ...v, donorName: e.target.value })}
              maxLength={255}
              placeholder="For example: the family of Nana Kwame Boaten"
            />
          </Field>
        )}
        <Field
          label="Title"
          required
          error={errors.title}
          help={fromList ? 'For example: Stool lands files, 1946–1958' : 'For example: Papers of Opanin Kofi Mensah'}
        >
          <Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={500} />
        </Field>
        <div className="w-48">
          <Field label="Date received" error={errors.receivedDate}>
            <Input
              type="date"
              value={v.receivedDate || todayGh()}
              max={todayGh()}
              onChange={(e) => setV({ ...v, receivedDate: e.target.value })}
            />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Renders the list.
 *
 * @returns {JSX.Element}
 */
export default function AccessionsPage() {
  const { can } = useCan();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'open';
  const q = params.get('q') || '';
  const depositingBodyId = params.get('depositingBodyId') || '';
  const page = Number(params.get('page') || 1);
  const [recording, setRecording] = useState(false);
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setParams(next, { replace: true });
  };
  const { data, isLoading, error, refetch } = useApi('accessions', '/accessions', {
    status: status === 'all' ? '' : status,
    q,
    depositingBodyId,
    page,
    pageSize: 25,
  });
  const counts = data?.meta?.statusCounts || {};
  const open = (counts.draft || 0) + (counts.submitted || 0) + (counts.queried || 0) + (counts.approved || 0);
  const columns = [
    {
      id: 'number',
      header: 'Number',
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.number}</span>,
    },
    {
      id: 'title',
      header: 'Accession',
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="truncate font-semibold">{row.original.title}</p>
          <p className="truncate text-xs text-ink-soft">
            {ACCESSION_METHODS[row.original.method]} from{' '}
            {row.original.depositingBody?.name || row.original.donorName || '—'}
          </p>
        </div>
      ),
    },
    { id: 'received', header: 'Received', cell: ({ row }) => fmtDate(row.original.receivedDate) || '—' },
    { id: 'lines', header: 'Lines', cell: ({ row }) => row.original.lineCount },
    {
      id: 'status',
      header: 'Stage',
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5">
          <StatusBadge status={row.original.status} label={ACCESSION_STATUS[row.original.status]} />
          {row.original.isQuarantined && <Badge tone="red">Quarantine</Badge>}
        </span>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        title="Accessions"
        description="Transfers, donations and deposits received, from recording to records in the catalogue."
        actions={
          <>
            <Button variant="secondary" icon={Landmark} to="/staff/accessions/bodies">
              Depositing bodies
            </Button>
            {can('accessions.create') && (
              <Button icon={Plus} onClick={() => setRecording(true)}>
                Record an accession
              </Button>
            )}
          </>
        }
      />
      <Tabs
        className="mb-4"
        value={status}
        onChange={(v) => set({ status: v, page: '' })}
        tabs={[
          { value: 'open', label: 'In hand', count: open },
          { value: 'submitted', label: 'To approve', count: counts.submitted || 0 },
          { value: 'queried', label: 'Queried', count: counts.queried || 0 },
          { value: 'approved', label: 'Records to make', count: counts.approved || 0 },
          { value: 'closed', label: 'Closed' },
          { value: 'all', label: 'All' },
        ]}
      />
      <DataTable
        id="accessions"
        columns={columns}
        data={data?.data}
        total={data?.meta?.total}
        page={page}
        pageSize={25}
        onChange={(p) => set({ page: p.page ? String(p.page) : '' })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        onRowClick={(r) => navigate(`/staff/accessions/${r.id}`)}
        toolbar={
          <SearchInput value={q} onChange={(v) => set({ q: v, page: '' })} placeholder="Number, title or source" />
        }
        empty={
          <EmptyState
            icon={PackageOpen}
            title={status === 'open' ? 'Nothing in hand' : 'No accessions here'}
            description={status === 'open' ? 'Every accession recorded has been closed.' : ''}
          />
        }
      />
      <RecordDialog open={recording} onClose={() => setRecording(false)} />
    </div>
  );
}
