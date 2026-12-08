/**
 * Staff list of items, with a tab for each workflow stage showing how many items are at that stage, a search box and
 * filters for type, access level, unit and shelf.
 *
 * @author Kwasi Adabo Boakye
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileDown, PackagePlus } from 'lucide-react';
import { download } from '../../lib/api.js';
import { useApi } from '../../lib/query.js';
import { useQueryParams } from '../../hooks/useQueryParams.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { SearchInput, FilterSelect } from '../../components/search/SearchInput.jsx';
import { Button, StatusBadge, AccessBadge, Tabs } from '../../components/ui/index.js';
import { relative } from '../../utils/format.js';
import { ITEM_TYPES, ITEM_STATUSES, ACCESS_LEVELS, itemDates } from './labels.js';
import { useShelves, groupByArea } from '../shelves/shelves.js';
import { useUnits } from '../units/units.js';

/**
 * Renders the items list.
 *
 * @returns {JSX.Element}
 */
export default function ItemsPage() {
  const navigate = useNavigate();
  const { can } = useCan();
  const [indexing, setIndexing] = useState(false);
  const [p, set] = useQueryParams({ pageSize: 25, sort: 'updatedAt', order: 'desc' });
  const { data, isLoading, error, refetch } = useApi('items', '/items', {
    page: p.page,
    pageSize: p.pageSize,
    sort: p.sort,
    order: p.order,
    q: p.q,
    status: p.status,
    itemType: p.itemType,
    accessLevel: p.accessLevel,
    shelfId: p.shelfId,
    unitId: p.unitId,
  });
  const shelves = useShelves(true).data?.data ?? [];
  const units = useUnits(true).data?.data ?? [];
  const counts = data?.meta?.statusCounts || {};
  const all = Object.values(counts).reduce((n, c) => n + c, 0);
  const columns = useMemo(
    () => [
      {
        id: 'item',
        header: 'Item',
        sortKey: 'title',
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="font-semibold">{row.original.title}</p>
            <p className="text-xs text-ink-soft">
              {row.original.referenceCode} · {ITEM_TYPES[row.original.itemType]} · {itemDates(row.original)}
            </p>
          </div>
        ),
      },
      {
        id: 'status',
        header: 'Stage',
        sortKey: 'status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      { id: 'access', header: 'Access', cell: ({ row }) => <AccessBadge level={row.original.accessLevel} /> },
      { id: 'scans', header: 'Scans', cell: ({ row }) => row.original.fileCount || '—' },
      { id: 'unit', header: 'Unit', cell: ({ row }) => row.original.unit?.name || '—' },
      { id: 'shelf', header: 'Shelf', cell: ({ row }) => row.original.shelf?.name || '—' },
      {
        id: 'updated',
        header: 'Last change',
        sortKey: 'updatedAt',
        cell: ({ row }) => relative(row.original.updatedAt),
      },
    ],
    [],
  );
  return (
    <div>
      <PageHeader
        title="Items"
        description="Everything the library holds, at each stage from registration to the public portal."
        actions={
          <>
            <Button
              variant="secondary"
              icon={FileDown}
              loading={indexing}
              title="A Word document listing every unit's items shelf by shelf"
              onClick={async () => {
                setIndexing(true);
                try {
                  await download(`/units/archives-index${p.unitId ? `?unitId=${p.unitId}` : ''}`);
                } finally {
                  setIndexing(false);
                }
              }}
            >
              {p.unitId ? 'Archives index of this unit' : 'Archives index'}
            </Button>
            {can('items.create') && (
              <Button icon={PackagePlus} to="/staff/items/new">
                Register an item
              </Button>
            )}
          </>
        }
      />
      <Tabs
        className="mb-4"
        value={p.status || ''}
        onChange={(v) => set({ status: v })}
        tabs={[
          { value: '', label: 'All', count: all },
          ...Object.entries(ITEM_STATUSES).map(([value, label]) => ({ value, label, count: counts[value] || 0 })),
        ]}
      />
      <DataTable
        id="items"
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
        onRowClick={(r) => navigate(`/staff/items/${r.id}`)}
        empty="No items match."
        toolbar={
          <>
            <SearchInput
              value={p.q}
              onChange={(q) => set({ q })}
              placeholder="Title, reference, creator, unit or shelf"
            />
            <FilterSelect
              label="Type"
              value={p.itemType}
              onChange={(v) => set({ itemType: v })}
              options={Object.entries(ITEM_TYPES).map(([value, label]) => ({ value, label }))}
            />
            <FilterSelect
              label="Access"
              value={p.accessLevel}
              onChange={(v) => set({ accessLevel: v })}
              options={Object.entries(ACCESS_LEVELS).map(([value, a]) => ({ value, label: a.label }))}
            />
            {units.length > 0 && (
              <FilterSelect
                label="Unit"
                value={p.unitId}
                onChange={(v) => set({ unitId: v })}
                options={units.map((u) => ({ value: u.id, label: u.name }))}
              />
            )}
            {shelves.length > 0 && (
              <FilterSelect
                label="Shelf"
                value={p.shelfId}
                onChange={(v) => set({ shelfId: v })}
                options={groupByArea(shelves).flatMap(({ area, shelves: list }) =>
                  list.map((s) => ({
                    value: s.id,
                    label: area && !s.name.startsWith(area) ? `${area} · ${s.name}` : s.name,
                  })),
                )}
              />
            )}
          </>
        }
      />
    </div>
  );
}
