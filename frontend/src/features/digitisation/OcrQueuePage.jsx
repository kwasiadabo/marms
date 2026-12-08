/**
 * OCR review queue: scans whose machine-read text waits for review, has been approved, or failed (ported from
 * UG-ARMS).
 *
 * @author Kwasi Adabo Boakye
 */

import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../../lib/query.js';
import { useQueryParams } from '../../hooks/useQueryParams.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import { Badge, StatusBadge, Tabs } from '../../components/ui/index.js';
import { relative } from '../../utils/format.js';

/**
 * Lists scans with OCR output: page counts, how many pages are approved or flagged, and mean confidence. Opening a
 * row starts the page-by-page review.
 *
 * @returns {JSX.Element}
 */
export default function OcrQueuePage() {
  const navigate = useNavigate();
  const [p, set] = useQueryParams({ pageSize: 25, state: 'needs_review' });
  const { data, isLoading, error, refetch } = useApi('ocr-queue', '/ocr/queue', {
    page: p.page,
    pageSize: p.pageSize,
    state: p.state,
    q: p.q,
  });
  const columns = useMemo(
    () => [
      {
        id: 'item',
        header: 'Record',
        cell: ({ row }) => (
          <span>
            <span className="font-mono text-xs text-accent-700">{row.original.item.referenceCode}</span>{' '}
            <span className="font-semibold">{row.original.item.title}</span>
          </span>
        ),
      },
      { id: 'scan', header: 'Scan', cell: ({ row }) => row.original.label || row.original.originalFilename },
      {
        id: 'pages',
        header: 'Pages approved',
        cell: ({ row }) =>
          row.original.ocrStatus === 'failed' ? (
            <StatusBadge status="failed" label="OCR failed" />
          ) : (
            <span className="tabular-nums">
              {row.original.review.approved} of {row.original.review.pages}
            </span>
          ),
      },
      {
        id: 'flagged',
        header: 'Flagged',
        cell: ({ row }) =>
          row.original.review.needsReview ? (
            <Badge tone="amber">{row.original.review.needsReview} to check</Badge>
          ) : (
            '—'
          ),
      },
      {
        id: 'confidence',
        header: 'Confidence',
        cell: ({ row }) =>
          row.original.review.meanConfidence === null ? '—' : `${Math.round(row.original.review.meanConfidence)}%`,
      },
      { id: 'updated', header: 'Updated', cell: ({ row }) => relative(row.original.updatedAt) },
    ],
    [],
  );
  return (
    <div>
      <PageHeader
        title="OCR review"
        description="Machine-read text is not searchable until someone checks it. Correct each page against the scan, then approve it."
      />
      <Tabs
        className="mb-4"
        value={p.state}
        onChange={(state) => set({ state })}
        tabs={[
          { value: 'needs_review', label: 'To review' },
          { value: 'approved', label: 'Approved' },
          { value: 'failed', label: 'Failed' },
          { value: 'all', label: 'All' },
        ]}
      />
      <DataTable
        id="ocr-queue"
        columns={columns}
        data={data?.data}
        total={data?.meta.total}
        page={p.page}
        pageSize={p.pageSize}
        onChange={(x) => set(x, { resetPage: !('page' in x) })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        onRowClick={(r) => navigate(`/staff/ocr/${r.id}`)}
        empty={p.state === 'needs_review' ? 'Nothing waiting for review.' : 'No scans here.'}
        toolbar={<SearchInput value={p.q} onChange={(q) => set({ q })} placeholder="Reference code or title" />}
      />
    </div>
  );
}
