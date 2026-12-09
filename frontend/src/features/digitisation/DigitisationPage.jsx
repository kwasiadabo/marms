/**
 * Digitisation overview: batches and projects in tabs (ported from UG-ARMS).
 *
 * @author Kwasi Adabo Boakye
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { useQueryParams } from '../../hooks/useQueryParams.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import { Button, Tabs, Dialog, Field, Input, Textarea, Select, Badge, StatusBadge } from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { BATCH_STATUSES, PRIORITIES, DigStatus, Progress } from './shared.jsx';
import { QualityProfiles } from './QualityProfiles.jsx';
import { UnitSelect } from '../units/UnitSelect.jsx';
import { useUnits } from '../units/units.js';

const EMPTY_PROJECT = {
  unitId: '',
  title: '',
  description: '',
  priority: 'normal',
  startDate: '',
  targetDate: '',
  qualityProfileId: '',
};

/**
 * Lists digitisation batches (project, operator, items captured, progress and status), projects, and the capture
 * standards. Those who manage digitisation can propose a project; someone else must approve it before batches are
 * planned in it.
 *
 * @returns {JSX.Element}
 */
export default function DigitisationPage() {
  const navigate = useNavigate();
  const { can } = useCan();
  const [p, set] = useQueryParams({ pageSize: 25, tab: 'batches' });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY_PROJECT);
  const units = useUnits(true).data?.data ?? [];
  const unitRequired = units.some((u) => u.active);
  const profiles = useApi('quality-profiles', '/digitisation/quality-profiles', null, { enabled: open });
  const projects = useApi(
    'digitisation-projects',
    '/digitisation/projects',
    { page: p.page, pageSize: p.pageSize, q: p.q, status: p.status, unitId: p.unitId },
    { enabled: p.tab === 'projects' },
  );
  const batches = useApi(
    'digitisation-batches',
    '/digitisation/batches',
    { page: p.page, pageSize: p.pageSize, q: p.q, status: p.status, mine: p.mine },
    { enabled: p.tab === 'batches' },
  );
  const create = useApiMutation((b) => post('/digitisation/projects', b), {
    success: 'Project proposed',
    invalidate: ['digitisation-projects'],
    onSuccess: (r) => navigate(`/staff/digitisation/projects/${r.data.id}`),
  });

  const projectCols = useMemo(
    () => [
      {
        id: 'code',
        header: 'Code',
        cell: ({ row }) => <span className="font-mono text-xs text-accent-700">{row.original.code}</span>,
      },
      {
        id: 'title',
        header: 'Project',
        cell: ({ row }) => <span className="font-semibold">{row.original.title}</span>,
      },
      { id: 'unit', header: 'Record group', cell: ({ row }) => row.original.unit?.name || '—' },
      {
        id: 'priority',
        header: 'Priority',
        cell: ({ row }) => (
          <Badge
            tone={row.original.priority === 'urgent' ? 'red' : row.original.priority === 'high' ? 'amber' : 'neutral'}
          >
            {PRIORITIES[row.original.priority]}
          </Badge>
        ),
      },
      { id: 'batches', header: 'Batches', cell: ({ row }) => row.original.batches.length },
      { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      { id: 'target', header: 'Target date', cell: ({ row }) => fmtDate(row.original.targetDate) },
    ],
    [],
  );
  const batchCols = useMemo(
    () => [
      {
        id: 'no',
        header: 'Batch',
        cell: ({ row }) => <span className="font-mono text-xs text-accent-700">{row.original.batchNumber}</span>,
      },
      { id: 'project', header: 'Project', cell: ({ row }) => row.original.project?.title },
      { id: 'operator', header: 'Operator', cell: ({ row }) => row.original.operator?.fullName || '—' },
      {
        id: 'items',
        header: 'Captured',
        cell: ({ row }) => `${row.original.progress.captured} of ${row.original.progress.items}`,
      },
      {
        id: 'progress',
        header: 'Progress',
        cell: ({ row }) => <Progress value={row.original.progress.percentComplete} />,
      },
      { id: 'status', header: 'Status', cell: ({ row }) => <DigStatus status={row.original.status} /> },
    ],
    [],
  );

  const statusFilter = (options) => (
    <select
      aria-label="Status"
      value={p.status || ''}
      onChange={(e) => set({ status: e.target.value })}
      className="h-9 rounded-lg border border-line bg-white px-2 text-sm"
    >
      <option value="">All statuses</option>
      {Object.entries(options).map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );

  return (
    <div>
      <PageHeader
        title="Digitisation"
        description="Projects plan what is digitised; batches track capture, processing, quality review and rework, then send the records on for approval."
        actions={
          can('digitisation.manage') && (
            <Button icon={Plus} onClick={() => setOpen(true)}>
              Propose a project
            </Button>
          )
        }
      />
      <Tabs
        className="mb-4"
        value={p.tab}
        onChange={(tab) => set({ tab, status: '', q: '', mine: '' })}
        tabs={[
          { value: 'batches', label: 'Batches' },
          { value: 'projects', label: 'Projects' },
          { value: 'standards', label: 'Capture standards' },
        ]}
      />
      {p.tab === 'standards' && <QualityProfiles />}
      {p.tab === 'projects' && (
        <DataTable
          id="dig-projects"
          columns={projectCols}
          data={projects.data?.data}
          total={projects.data?.meta.total}
          page={p.page}
          pageSize={p.pageSize}
          onChange={(x) => set(x, { resetPage: !('page' in x) })}
          loading={projects.isLoading}
          error={projects.error}
          onRowClick={(r) => navigate(`/staff/digitisation/projects/${r.id}`)}
          empty="No digitisation projects yet."
          toolbar={
            <>
              <SearchInput value={p.q} onChange={(q) => set({ q })} placeholder="Code or title" />
              {statusFilter({
                proposed: 'Awaiting approval',
                approved: 'Approved',
                active: 'Active',
                completed: 'Completed',
                cancelled: 'Cancelled',
              })}
              {units.length > 0 && (
                <select
                  aria-label="Record group"
                  value={p.unitId || ''}
                  onChange={(e) => set({ unitId: e.target.value })}
                  className="h-9 rounded-lg border border-line bg-white px-2 text-sm"
                >
                  <option value="">All record groups</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )}
            </>
          }
        />
      )}
      {p.tab === 'batches' && (
        <DataTable
          id="dig-batches"
          columns={batchCols}
          data={batches.data?.data}
          total={batches.data?.meta.total}
          page={p.page}
          pageSize={p.pageSize}
          onChange={(x) => set(x, { resetPage: !('page' in x) })}
          loading={batches.isLoading}
          error={batches.error}
          onRowClick={(r) => navigate(`/staff/digitisation/batches/${r.id}`)}
          empty="No batches yet. Batches are planned inside an approved project."
          toolbar={
            <>
              <SearchInput value={p.q} onChange={(q) => set({ q })} placeholder="Batch number" />
              {statusFilter(BATCH_STATUSES)}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-brand-700"
                  checked={p.mine === 'true'}
                  onChange={(e) => set({ mine: e.target.checked ? 'true' : '' })}
                />
                Mine
              </label>
            </>
          }
        />
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Propose a digitisation project"
        description="Another person who manages digitisation must approve the project before batches can be planned."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={f.title.trim().length < 3 || (unitRequired && !f.unitId)}
              loading={create.isPending}
              onClick={() =>
                create.mutate({
                  unitId: f.unitId || null,
                  title: f.title,
                  description: f.description || null,
                  priority: f.priority,
                  startDate: f.startDate || null,
                  targetDate: f.targetDate || null,
                  qualityProfileId: f.qualityProfileId || null,
                })
              }
            >
              Propose project
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Record group"
            required={unitRequired}
            className="sm:col-span-2"
            help="The archive record group the project belongs to"
          >
            <UnitSelect value={f.unitId} onChange={(e) => setF({ ...f, unitId: e.target.value })} />
          </Field>
          <Field label="Title" required className="sm:col-span-2">
            <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <Field label="Capture standard">
            <Select
              value={f.qualityProfileId}
              onChange={(e) => setF({ ...f, qualityProfileId: e.target.value })}
              placeholder="None"
            >
              {(profiles.data?.data || []).map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name} ({q.minResolutionDpi} dpi)
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
              {Object.entries(PRIORITIES).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start date">
            <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
          </Field>
          <Field label="Target date">
            <Input type="date" value={f.targetDate} onChange={(e) => setF({ ...f, targetDate: e.target.value })} />
          </Field>
          <Field label="What will be digitised, and why" className="sm:col-span-2">
            <Textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
