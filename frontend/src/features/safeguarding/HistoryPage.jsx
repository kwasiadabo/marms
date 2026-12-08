/**
 * The searcher history: every record issued at the search-room desk, who had it, at which seat, from when to when,
 * who issued and received it and its condition each way. For investigations; the times can be matched to CCTV
 * footage. It can be downloaded as a spreadsheet (CSV), which is recorded in the audit trail.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, History } from 'lucide-react';
import { useApi } from '../../lib/query.js';
import { download, errorMessage } from '../../lib/api.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { Button, EmptyState, Input } from '../../components/ui/index.js';
import { toast } from 'sonner';
import { CONDITIONS } from '../searchroom/labels.js';

const at = (v) => (v ? new Date(v).toISOString().replace('T', ' ').slice(0, 16) : '');

/**
 * Renders the history.
 *
 * @returns {JSX.Element}
 */
export default function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const f = {
    q: params.get('q') || '',
    from: params.get('from') || '',
    to: params.get('to') || '',
    userId: params.get('userId') || '',
    itemId: params.get('itemId') || '',
  };
  const page = Number(params.get('page') || 1);
  const [busy, setBusy] = useState(false);
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setParams(next, { replace: true });
  };
  const { data, isLoading, error, refetch } = useApi('history', '/safeguarding/history', { ...f, page, pageSize: 50 });
  const columns = [
    {
      id: 'issued',
      header: 'Issued (GMT)',
      cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs">{at(row.original.issuedAt)}</span>,
    },
    {
      id: 'returned',
      header: 'Returned',
      cell: ({ row }) =>
        row.original.returnedAt ? (
          <span className="whitespace-nowrap font-mono text-xs">{at(row.original.returnedAt).slice(11)}</span>
        ) : (
          <span className="text-xs font-semibold text-red-700">Still out</span>
        ),
    },
    {
      id: 'searcher',
      header: 'Searcher',
      cell: ({ row }) => (
        <Link className="font-semibold hover:underline" to={`/staff/searchers/${row.original.userId}`}>
          {row.original.user?.fullName}
        </Link>
      ),
    },
    {
      id: 'record',
      header: 'Record',
      cell: ({ row }) => (
        <Link className="hover:underline" to={`/staff/items/${row.original.itemId}?tab=safeguarding`}>
          <span className="mr-2 font-mono text-xs font-semibold">
            {row.original.item?.archivalReference || row.original.item?.referenceCode}
          </span>
          {row.original.item?.title}
        </Link>
      ),
    },
    { id: 'seat', header: 'Seat', cell: ({ row }) => row.original.visit?.seat || '—' },
    {
      id: 'condition',
      header: 'Condition',
      cell: ({ row }) => {
        const { conditionOut: o, conditionIn: i } = row.original;
        const worse = i && ['poor', 'damaged'].includes(i) && i !== o;
        return (
          <span className={worse ? 'font-semibold text-red-700' : ''}>
            {CONDITIONS[o] || '—'} → {CONDITIONS[i] || '—'}
          </span>
        );
      },
    },
    {
      id: 'staff',
      header: 'Staff',
      cell: ({ row }) => (
        <span className="text-xs text-ink-soft">
          {row.original.issuedBy?.fullName}
          {row.original.returnedBy && row.original.returnedBy.id !== row.original.issuedBy?.id
            ? ` / ${row.original.returnedBy.fullName}`
            : ''}
        </span>
      ),
    },
  ];
  const exportCsv = async () => {
    setBusy(true);
    try {
      const qs = new URLSearchParams(Object.entries({ ...f, format: 'csv' }).filter(([, v]) => v));
      await download(`/safeguarding/history?${qs}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <PageHeader
        title="Searcher history"
        description="Who had which record at the desk, and when. Times are GMT (Ghana time) and can be matched to CCTV footage."
        actions={
          <Button variant="secondary" icon={Download} loading={busy} onClick={exportCsv}>
            Download (CSV)
          </Button>
        }
      />
      {(f.userId || f.itemId) && (
        <p className="mb-3 text-sm">
          Showing one {f.userId ? 'searcher' : 'record'} only.{' '}
          <button
            className="font-semibold text-brand-700 hover:underline"
            onClick={() => set({ userId: '', itemId: '' })}
          >
            Show everyone
          </button>
        </p>
      )}
      <DataTable
        id="history"
        columns={columns}
        data={data?.data}
        total={data?.meta?.total}
        page={page}
        pageSize={50}
        onChange={(p) => set({ page: p.page ? String(p.page) : '' })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        toolbar={
          <>
            <SearchInput
              value={f.q}
              onChange={(v) => set({ q: v, page: '' })}
              placeholder="Searcher, reference or title"
            />
            <div className="w-40 shrink-0">
              <Input
                type="date"
                aria-label="From"
                className="h-9 w-40"
                value={f.from}
                onChange={(e) => set({ from: e.target.value, page: '' })}
              />
            </div>
            <div className="w-40 shrink-0">
              <Input
                type="date"
                aria-label="To"
                className="h-9 w-40"
                value={f.to}
                onChange={(e) => set({ to: e.target.value, page: '' })}
              />
            </div>
          </>
        }
        empty={<EmptyState icon={History} title="No records issued" description="Try other dates or words." />}
      />
    </div>
  );
}
