/**
 * Stocktaking: the stocktakes carried out, with their results, and a form to start one for a record group, one class
 * of a record group, or a location in the repository.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, Plus } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageLoader,
  StatusBadge,
} from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { UnitSelect } from '../units/UnitSelect.jsx';
import { ClassSelect } from '../units/ClassSelect.jsx';
import { ShelfSelect } from '../shelves/ShelfSelect.jsx';
import { STOCKTAKE_STATUS } from './labels.js';

/**
 * Starts a stocktake.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function StartDialog({ open, onClose }) {
  const navigate = useNavigate();
  const [by, setBy] = useState('class');
  const [v, setV] = useState({ unitId: '', classId: '', shelfId: '', title: '' });
  const start = useApiMutation(
    () =>
      post('/safeguarding/stocktakes', {
        ...(by === 'shelf' ? { shelfId: v.shelfId } : by === 'class' ? { classId: v.classId } : { unitId: v.unitId }),
        title: v.title || undefined,
      }),
    {
      success: (r) =>
        `${r.data.number} started: ${r.data.counts.total} record${r.data.counts.total === 1 ? '' : 's'} on the list`,
      invalidate: ['stocktakes'],
      onSuccess: (r) => navigate(`/staff/stocktakes/${r.data.id}`),
    },
  );
  const ready = by === 'shelf' ? v.shelfId : by === 'class' ? v.classId : v.unitId;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Start a stocktake"
      description="A list is made of every record that should be there; go along the shelves and mark each one."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ready} loading={start.isPending} onClick={() => start.mutate()}>
            Start
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="What to check">
          {[
            ['class', 'A class'],
            ['unit', 'A record group'],
            ['shelf', 'A location'],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={by === k}
              onClick={() => setBy(k)}
              className={`rounded-lg border p-2.5 text-sm font-semibold ${by === k ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line hover:bg-canvas'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {by !== 'shelf' && (
          <Field label="Record group" required>
            <UnitSelect value={v.unitId} onChange={(e) => setV({ ...v, unitId: e.target.value, classId: '' })} />
          </Field>
        )}
        {by === 'class' && (
          <Field label="Class" required>
            <ClassSelect
              unitId={v.unitId}
              value={v.classId}
              onChange={(e) => setV({ ...v, classId: e.target.value })}
              disabled={!v.unitId}
            />
          </Field>
        )}
        {by === 'shelf' && (
          <Field label="Location" required>
            <ShelfSelect value={v.shelfId} onChange={(e) => setV({ ...v, shelfId: e.target.value })} />
          </Field>
        )}
        <Field label="Title" help="Optional; for example: Annual stocktake 2026">
          <Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={255} />
        </Field>
      </div>
    </Dialog>
  );
}

/**
 * Renders the list of stocktakes.
 *
 * @returns {JSX.Element}
 */
export default function StocktakesPage() {
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const { data, isLoading, error, refetch } = useApi('stocktakes', '/safeguarding/stocktakes');
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const list = data.data;
  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Stocktaking"
        description="Check the records on the shelves against the list. Missing and misplaced records go into the register."
        actions={
          <Button icon={Plus} onClick={() => setStarting(true)}>
            Start a stocktake
          </Button>
        }
      />
      <Card>
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => navigate(`/staff/stocktakes/${s.id}`)}
                  className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left text-sm hover:bg-canvas"
                >
                  <span className="w-28 font-mono text-xs">{s.number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{s.title}</span>
                    <span className="text-xs text-ink-soft">
                      {fmtDate(s.startedAt)} · {s.startedBy?.fullName}
                    </span>
                  </span>
                  <span className="text-xs text-ink-soft">
                    {s.counts.total - s.counts.pending}/{s.counts.total} checked
                    {s.counts.missing ? ` · ${s.counts.missing} missing` : ''}
                    {s.counts.elsewhere + s.counts.unexpected
                      ? ` · ${s.counts.elsewhere + s.counts.unexpected} misplaced`
                      : ''}
                  </span>
                  <StatusBadge status={s.status} label={STOCKTAKE_STATUS[s.status]} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={ClipboardList}
            title="No stocktakes yet"
            description="Start with one class or one location at a time."
            action={
              <Button icon={Plus} onClick={() => setStarting(true)}>
                Start a stocktake
              </Button>
            }
          />
        )}
      </Card>
      <StartDialog open={starting} onClose={() => setStarting(false)} />
    </div>
  );
}
