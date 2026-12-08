/**
 * Staff list of requests from the public, with a tab per type showing how many are waiting, a status filter and a
 * day filter for the reading-room visits booked on that day.
 *
 * @author Kwasi Adabo Boakye
 */

import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../../lib/query.js';
import { useQueryParams } from '../../hooks/useQueryParams.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { SearchInput, FilterSelect } from '../../components/search/SearchInput.jsx';
import { Button, Input, StatusBadge, Tabs } from '../../components/ui/index.js';
import { fmtDate, fmtDateTime, relative } from '../../utils/format.js';
import { REQUEST_TYPES } from '../items/labels.js';

/**
 * Renders the requests list.
 *
 * @returns {JSX.Element}
 */
export default function RequestsPage() {
  const navigate = useNavigate();
  const [p, set] = useQueryParams({ pageSize: 25, sort: 'createdAt', order: 'desc' });
  const { data, isLoading, error, refetch } = useApi('requests', '/requests', {
    page: p.page,
    pageSize: p.pageSize,
    sort: p.sort,
    order: p.order,
    q: p.q,
    type: p.type,
    status: p.status,
    scheduledOn: p.scheduledOn,
  });
  const open = data?.meta?.openCounts || {};
  const today = new Date().toISOString().slice(0, 10);
  const columns = useMemo(
    () => [
      {
        id: 'ref',
        header: 'Request',
        sortKey: 'referenceNumber',
        cell: ({ row }) => (
          <div>
            <p className="font-semibold">{row.original.referenceNumber}</p>
            <p className="text-xs text-ink-soft">{REQUEST_TYPES[row.original.type]}</p>
          </div>
        ),
      },
      {
        id: 'who',
        header: 'From',
        cell: ({ row }) => (
          <div>
            <p>{row.original.requester?.fullName}</p>
            <p className="text-xs text-ink-soft">{row.original.requester?.email}</p>
          </div>
        ),
      },
      {
        id: 'what',
        header: 'About',
        cell: ({ row }) => row.original.subject || (row.original.itemCount ? `${row.original.itemCount} item(s)` : '—'),
      },
      {
        id: 'when',
        header: 'Day',
        sortKey: 'scheduledFor',
        cell: ({ row }) =>
          row.original.scheduledFor
            ? fmtDateTime(row.original.scheduledFor)
            : row.original.preferredDate
              ? `Asked for ${fmtDate(row.original.preferredDate)}`
              : '—',
      },
      {
        id: 'status',
        header: 'Status',
        sortKey: 'status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      { id: 'created', header: 'Received', sortKey: 'createdAt', cell: ({ row }) => relative(row.original.createdAt) },
    ],
    [],
  );
  return (
    <div>
      <PageHeader
        title="Requests"
        description="Search-room visits, copies and enquiries from registered searchers."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => set({ type: 'visit', status: 'approved', scheduledOn: today })}
          >
            Today&apos;s visits
          </Button>
        }
      />
      <Tabs
        className="mb-4"
        value={p.type || ''}
        onChange={(v) => set({ type: v, scheduledOn: v === 'visit' ? p.scheduledOn : '' })}
        tabs={[
          { value: '', label: 'All', count: Object.values(open).reduce((n, c) => n + c, 0) },
          ...Object.entries(REQUEST_TYPES).map(([value, label]) => ({ value, label, count: open[value] || 0 })),
        ]}
      />
      <p className="mb-3 text-xs text-ink-soft">Tab counts show requests waiting for a first answer.</p>
      <DataTable
        id="requests"
        columns={columns}
        data={data?.data}
        total={data?.meta.total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        order={p.order}
        onChange={(x) => set(x, { resetPage: !('page' in x) })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        onRowClick={(r) => navigate(`/staff/requests/${r.id}`)}
        empty="No requests match."
        toolbar={
          <>
            <SearchInput value={p.q} onChange={(q) => set({ q })} placeholder="Reference, name or subject" />
            <FilterSelect
              label="Status"
              value={p.status}
              onChange={(v) => set({ status: v })}
              options={['submitted', 'approved', 'completed', 'declined', 'cancelled'].map((s) => ({
                value: s,
                label: s[0].toUpperCase() + s.slice(1),
              }))}
            />
            <div className="w-44 shrink-0">
              <Input
                type="date"
                aria-label="Visits on"
                className="h-9 w-40"
                value={p.scheduledOn || ''}
                onChange={(e) => set({ scheduledOn: e.target.value, type: e.target.value ? 'visit' : p.type })}
              />
            </div>
          </>
        }
      />
    </div>
  );
}
