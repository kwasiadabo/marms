/**
 * Catalogue search on the public portal: a search box, filters for type, years and scans, sorting, and paged results.
 * The search and filters are kept in the address, so a search can be bookmarked or shared.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useApi } from '../../lib/query.js';
import { useQueryParams } from '../../hooks/useQueryParams.js';
import { Button, Checkbox, EmptyState, ErrorState, Input, Select, Skeleton } from '../../components/ui/index.js';
import { fmtNumber } from '../../utils/format.js';
import { ITEM_TYPES } from '../items/labels.js';
import { ItemCard } from './ItemCard.jsx';

const SORTS = {
  relevance: 'Best match',
  newest: 'Recently added',
  title: 'Title A–Z',
  year_asc: 'Oldest first',
  year_desc: 'Newest first',
};

/**
 * Renders the search page.
 *
 * @returns {JSX.Element}
 */
export default function SearchPage() {
  const [p, set] = useQueryParams({ pageSize: 20, sort: 'relevance' });
  const [q, setQ] = useState(p.q || '');
  const [years, setYears] = useState({ from: p.yearFrom || '', to: p.yearTo || '' });
  useEffect(() => setQ(p.q || ''), [p.q]);
  useEffect(() => {
    document.title = p.q ? `${p.q} · Search` : 'Search the finding aids';
  }, [p.q]);
  const { data, isLoading, error, refetch, isFetching } = useApi('public-search', '/public/items', {
    q: p.q,
    itemType: p.itemType,
    yearFrom: p.yearFrom,
    yearTo: p.yearTo,
    hasScans: p.hasScans,
    sort: p.sort,
    page: p.page,
    pageSize: p.pageSize,
  });
  const total = data?.meta.total ?? 0;
  const types = data?.meta.typeCounts || {};
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <form
        role="search"
        className="flex max-w-3xl gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          set({ q });
        }}
      >
        <label htmlFor="search-q" className="sr-only">
          Search the finding aids
        </label>
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"
            aria-hidden
          />
          <Input
            id="search-q"
            type="search"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Title, person, place, subject or words in a scan"
          />
        </div>
        <Button type="submit">Search</Button>
      </form>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside aria-label="Filters" className="space-y-6">
          <div>
            <p className="text-sm font-bold">Type</p>
            <ul className="mt-2 space-y-1 text-sm">
              <li>
                <button
                  type="button"
                  className={`w-full rounded px-2 py-1 text-left ${!p.itemType ? 'bg-brand-50 font-semibold text-brand-800' : 'hover:bg-canvas'}`}
                  onClick={() => set({ itemType: '' })}
                >
                  All types
                </button>
              </li>
              {Object.entries(ITEM_TYPES)
                .filter(([t]) => types[t] || p.itemType === t)
                .map(([t, label]) => (
                  <li key={t}>
                    <button
                      type="button"
                      className={`flex w-full justify-between rounded px-2 py-1 text-left ${p.itemType === t ? 'bg-brand-50 font-semibold text-brand-800' : 'hover:bg-canvas'}`}
                      onClick={() => set({ itemType: t })}
                    >
                      <span>{label}</span>
                      <span className="text-ink-soft">{fmtNumber(types[t] || 0)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              set({ yearFrom: years.from, yearTo: years.to });
            }}
          >
            <p className="text-sm font-bold">Years</p>
            <div className="mt-2 flex items-center gap-2">
              <Input
                aria-label="From year"
                inputMode="numeric"
                maxLength={4}
                placeholder="From"
                value={years.from}
                onChange={(e) => setYears({ ...years, from: e.target.value })}
              />
              <span aria-hidden>–</span>
              <Input
                aria-label="To year"
                inputMode="numeric"
                maxLength={4}
                placeholder="To"
                value={years.to}
                onChange={(e) => setYears({ ...years, to: e.target.value })}
              />
            </div>
            <Button type="submit" size="sm" variant="secondary" className="mt-2">
              Apply
            </Button>
          </form>
          <Checkbox
            label="Readable online"
            description="Only records with scans you can view"
            checked={p.hasScans === 'true'}
            onChange={(e) => set({ hasScans: e.target.checked ? 'true' : '' })}
          />
        </aside>

        <section aria-live="polite" aria-busy={isFetching}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-soft">
              {isLoading
                ? 'Searching…'
                : `${fmtNumber(total)} result${total === 1 ? '' : 's'}${p.q ? ` for “${p.q}”` : ''}`}
            </p>
            <label className="flex items-center gap-2 text-sm">
              Sort by
              <Select className="h-9 w-44" value={p.sort} onChange={(e) => set({ sort: e.target.value })}>
                {Object.entries(SORTS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {error && <ErrorState error={error} onRetry={refetch} />}
          {isLoading && (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-36" />
              ))}
            </div>
          )}
          {data && total === 0 && (
            <EmptyState
              icon={Search}
              title="Nothing found"
              description="Try fewer or different words, or remove a filter. You can also ask a librarian, who may know where to look."
              action={
                <Button variant="secondary" to="/request?type=enquiry">
                  Ask a question
                </Button>
              }
            />
          )}
          <div className="space-y-3">
            {data?.data.map((item) => (
              <ItemCard key={item.id} item={item} />
            ))}
          </div>
          {data && data.meta.totalPages > 1 && (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-center gap-3 text-sm">
              <Button
                variant="secondary"
                size="sm"
                disabled={p.page <= 1}
                onClick={() => set({ page: p.page - 1 }, { resetPage: false })}
              >
                Previous
              </Button>
              <span>
                Page {p.page} of {data.meta.totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={p.page >= data.meta.totalPages}
                onClick={() => set({ page: p.page + 1 }, { resetPage: false })}
              >
                Next
              </Button>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
