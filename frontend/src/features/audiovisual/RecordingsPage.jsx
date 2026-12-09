/**
 * Recordings: the video and sound recordings of cases and proceedings, with their transcription and translation.
 * Transcribers and translators start from "My work", reviewers from "To review"; those managing the work see the
 * backlog (recordings and hours at each stage, and each person's work in hand) and register new recordings.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Clapperboard, Plus } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { Button, Card, Dialog, EmptyState, Field, Input, StatusBadge, Tabs } from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { UnitSelect } from '../units/UnitSelect.jsx';
import { useUnits } from '../units/units.js';
import { RECORDING_STATUS, RECORDING_TONE, hours } from './labels.js';

/**
 * Registers a recording as a record and opens it.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function RegisterDialog({ open, onClose }) {
  const navigate = useNavigate();
  const units = useUnits().data?.data || [];
  const av = units.find((u) => u.code === 'AV');
  const empty = { title: '', recordedOn: '', event: '', parties: '', place: '', unitId: '' };
  const [v, setV] = useState(empty);
  const [errors, setErrors] = useState({});
  const make = useApiMutation(() => post('/recordings', { ...v, unitId: v.unitId || av?.id || null }), {
    success: 'Recording registered; add its file and assign a transcriber',
    invalidate: ['recordings'],
    onSuccess: (r) => {
      setV(empty);
      navigate(`/staff/recordings/${r.data.id}`);
    },
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const bind = (k) => ({ value: v[k], onChange: (e) => setV({ ...v, [k]: e.target.value }) });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Register a recording"
      description="It becomes a record in the catalogue. Add the video or sound file on the next page."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={v.title.trim().length < 3} loading={make.isPending} onClick={() => make.mutate()}>
            Register
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Title" required error={errors.title} className="sm:col-span-2">
          <Input
            {...bind('title')}
            maxLength={1000}
            placeholder="For example: Arbitration on the Asokore stool lands"
          />
        </Field>
        <Field label="Date recorded" error={errors.recordedOn}>
          <Input type="date" {...bind('recordedOn')} />
        </Field>
        <Field label="Record group" error={errors.unitId} help="Recordings have a group of their own">
          <UnitSelect {...bind('unitId')} value={v.unitId || av?.id || ''} />
        </Field>
        <Field label="Case or event" error={errors.event} className="sm:col-span-2">
          <Input {...bind('event')} maxLength={500} />
        </Field>
        <Field label="Parties" error={errors.parties} className="sm:col-span-2">
          <Input {...bind('parties')} maxLength={1000} placeholder="Who is heard: the parties, chiefs and elders" />
        </Field>
        <Field label="Place" error={errors.place}>
          <Input {...bind('place')} maxLength={255} placeholder="For example: Manhyia Palace" />
        </Field>
      </div>
    </Dialog>
  );
}

/**
 * The backlog: recordings and hours at each stage, and each person's work in hand.
 *
 * @returns {JSX.Element|null}
 */
function Backlog() {
  const { data } = useApi('recordings-backlog', '/recordings/backlog');
  const b = data?.data;
  if (!b) return null;
  const at = (s) => b.stages[s] || { recordings: 0, seconds: 0 };
  const cells = [
    ['Waiting for a transcriber', ['awaiting_transcriber']],
    ['Being transcribed', ['transcription', 'transcription_review']],
    ['Being translated', ['translation', 'translation_review']],
    ['Completed', ['completed']],
  ];
  return (
    <div className="mb-5 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cells.map(([label, stages]) => {
          const n = stages.reduce((acc, s) => acc + at(s).recordings, 0);
          const secs = stages.reduce((acc, s) => acc + at(s).seconds, 0);
          return (
            <Card key={label} className="px-4 py-3">
              <p className="text-xs font-semibold text-ink-soft uppercase">{label}</p>
              <p className="mt-1 text-2xl font-extrabold">{n}</p>
              <p className="text-xs text-ink-soft">{secs ? hours(secs) : 'length not known'}</p>
            </Card>
          );
        })}
      </div>
      <Card className="px-4 py-3 text-sm">
        <p className="mb-1 text-xs font-semibold text-ink-soft uppercase">Work in hand</p>
        {b.workload.length ? (
          <ul className="space-y-0.5">
            {b.workload.map((w) => (
              <li key={w.id} className="flex justify-between gap-2">
                <span>{w.fullName}</span>
                <span className="text-ink-soft">
                  {w.working} working · {w.inReview} in review · {hours(w.seconds)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-soft">Nobody has recordings in hand.</p>
        )}
        {b.withoutFile > 0 && <p className="mt-2 text-xs text-amber-800">{b.withoutFile} without a file yet</p>}
      </Card>
    </div>
  );
}

/**
 * Renders the list.
 *
 * @returns {JSX.Element}
 */
export default function RecordingsPage() {
  const { can, canAny } = useCan();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const worker = canAny('av.transcribe', 'av.translate');
  const view = params.get('view') || (worker ? 'mine' : can('av.review') ? 'review' : 'all');
  const q = params.get('q') || '';
  const page = Number(params.get('page') || 1);
  const [registering, setRegistering] = useState(false);
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, val] of Object.entries(patch)) val ? next.set(k, val) : next.delete(k);
    setParams(next, { replace: true });
  };
  const { data, isLoading, error, refetch } = useApi('recordings', '/recordings', {
    queue: ['mine', 'review'].includes(view) ? view : '',
    status: RECORDING_STATUS[view] ? view : '',
    q,
    page,
    pageSize: 25,
  });
  const counts = data?.meta?.statusCounts || {};
  const columns = [
    {
      id: 'record',
      header: 'Recording',
      cell: ({ row }) => {
        const r = row.original;
        return (
          <div className="min-w-0">
            <p className="truncate font-semibold">{r.item?.title}</p>
            <p className="truncate text-xs text-ink-soft">
              <span className="font-mono">{r.item?.archivalReference || r.item?.referenceCode}</span>
              {r.event ? ` · ${r.event}` : ''}
            </p>
          </div>
        );
      },
    },
    { id: 'recorded', header: 'Recorded', cell: ({ row }) => fmtDate(row.original.recordedOn) || '—' },
    {
      id: 'length',
      header: 'Length',
      cell: ({ row }) => (row.original.durationSeconds ? hours(row.original.durationSeconds) : '—'),
    },
    {
      id: 'people',
      header: 'Transcriber / translator',
      cell: ({ row }) => (
        <span className="text-xs">
          {row.original.transcriber?.fullName || '—'} / {row.original.translator?.fullName || '—'}
        </span>
      ),
    },
    {
      id: 'progress',
      header: 'Segments approved',
      cell: ({ row }) => {
        const p = row.original.progress;
        if (!p.segments) return <span className="text-xs text-ink-soft">none yet</span>;
        return (
          <span className="text-xs">
            Twi {p.twi.approved}/{p.segments} · English {p.english.approved}/{p.segments}
          </span>
        );
      },
    },
    {
      id: 'status',
      header: 'Stage',
      cell: ({ row }) => (
        <StatusBadge status={RECORDING_TONE[row.original.status]} label={RECORDING_STATUS[row.original.status]} />
      ),
    },
  ];
  const tabs = [
    ...(worker ? [{ value: 'mine', label: 'My work' }] : []),
    ...(can('av.review') ? [{ value: 'review', label: 'To review' }] : []),
    { value: 'all', label: 'All', count: Object.values(counts).reduce((a, b) => a + b, 0) || undefined },
    ...Object.entries(RECORDING_STATUS).map(([k, label]) => ({ value: k, label, count: counts[k] || 0 })),
  ];
  return (
    <div>
      <PageHeader
        title="Recordings"
        description="Video and sound recordings of cases and proceedings: transcribed in Twi, translated into English, segment by segment."
        actions={
          can('av.manage') && (
            <Button icon={Plus} onClick={() => setRegistering(true)}>
              Register a recording
            </Button>
          )
        }
      />
      {canAny('av.manage', 'av.review') && <Backlog />}
      <Tabs className="mb-4" value={view} onChange={(val) => set({ view: val, page: '' })} tabs={tabs} />
      <DataTable
        id="recordings"
        columns={columns}
        data={data?.data}
        total={data?.meta?.total}
        page={page}
        pageSize={25}
        onChange={(p) => set({ page: p.page ? String(p.page) : '' })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        onRowClick={(r) => navigate(`/staff/recordings/${r.id}`)}
        toolbar={
          <SearchInput value={q} onChange={(val) => set({ q: val, page: '' })} placeholder="Title, case or parties" />
        }
        empty={
          <EmptyState
            icon={Clapperboard}
            title={
              view === 'mine'
                ? 'Nothing assigned to you'
                : view === 'review'
                  ? 'Nothing to review'
                  : 'No recordings here'
            }
            description={view === 'mine' ? 'Recordings assigned to you appear here.' : ''}
          />
        }
      />
      <RegisterDialog open={registering} onClose={() => setRegistering(false)} />
    </div>
  );
}
