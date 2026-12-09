/**
 * The Safeguarding tab of a record: whether it is in the missing register, its condition history (from the desk,
 * stocktakes and inspections), and who has had it in the search room. Staff who keep the register can report it
 * missing or misplaced and note its condition after an inspection.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ClipboardCheck } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { useCan } from '../../hooks/useCan.js';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageLoader,
  StatusBadge,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { CONDITIONS } from '../searchroom/labels.js';
import { CONDITION_SOURCES, MISSING_KINDS, MISSING_KIND_HELP, MISSING_STATUS } from './labels.js';

/**
 * Reports a record missing, misplaced or mislabelled.
 *
 * @param {object} props
 * @param {object|null} props.item The record, or null when closed.
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
export function ReportMissingDialog({ item, onClose }) {
  const [v, setV] = useState({ kind: 'missing', details: '', lastSeen: '', foundAt: '' });
  const [openedFor, setOpenedFor] = useState(null);
  if (item !== openedFor) {
    setOpenedFor(item);
    setV({ kind: 'missing', details: '', lastSeen: '', foundAt: '' });
  }
  const report = useApiMutation(
    () =>
      post('/safeguarding/missing', {
        itemId: item.id,
        kind: v.kind,
        details: v.details,
        lastSeen: v.lastSeen || undefined,
        foundAt: v.kind === 'missing' ? undefined : v.foundAt || undefined,
      }),
    {
      success: (r) => `Entered in the register as ${r.data.number}`,
      invalidate: ['safeguarding', 'missing'],
      onSuccess: onClose,
    },
  );
  return (
    <Dialog
      open={Boolean(item)}
      onClose={onClose}
      title="Report a record"
      description={item ? `${item.archivalReference || item.referenceCode} ${item.title}` : ''}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={report.isPending}
            disabled={v.details.trim().length < 3}
            onClick={() => report.mutate()}
          >
            Enter in the register
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="What is wrong">
          {Object.entries(MISSING_KINDS).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={v.kind === k}
              onClick={() => setV({ ...v, kind: k })}
              className={`rounded-lg border p-3 text-left text-sm ${v.kind === k ? 'border-red-600 bg-red-50' : 'border-line hover:bg-canvas'}`}
            >
              <span className="block font-semibold">{label}</span>
              <span className="text-xs text-ink-soft">{MISSING_KIND_HELP[k]}</span>
            </button>
          ))}
        </div>
        <Field label="What happened" required help="Where staff looked, and what is on the shelf instead">
          <Textarea
            rows={3}
            value={v.details}
            onChange={(e) => setV({ ...v, details: e.target.value })}
            maxLength={2000}
          />
        </Field>
        <Field label="Last seen" help="For example: issued to a searcher on 3 March, or at the 2024 stocktake">
          <Input value={v.lastSeen} onChange={(e) => setV({ ...v, lastSeen: e.target.value })} maxLength={500} />
        </Field>
        {v.kind !== 'missing' && (
          <Field label="Where it is now">
            <Input value={v.foundAt} onChange={(e) => setV({ ...v, foundAt: e.target.value })} maxLength={500} />
          </Field>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Renders the tab.
 *
 * @param {object} props
 * @param {object} props.item The record.
 * @returns {JSX.Element}
 */
export function ItemSafeguarding({ item }) {
  const { can, canAny } = useCan();
  const { data, isLoading, error, refetch } = useApi(['safeguarding', item.id], `/safeguarding/items/${item.id}`);
  const [reporting, setReporting] = useState(null);
  const [inspect, setInspect] = useState(null);
  const note = useApiMutation((body) => post(`/safeguarding/items/${item.id}/conditions`, body), {
    success: 'Condition noted',
    invalidate: [
      ['safeguarding', item.id],
      ['item', item.id],
    ],
    onSuccess: () => setInspect(null),
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const s = data.data;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <div className="space-y-5">
        {s.openMissing ? (
          <Alert
            tone="danger"
            icon={AlertTriangle}
            title={`${MISSING_KINDS[s.openMissing.kind]}: ${s.openMissing.number}`}
          >
            Reported {fmtDate(s.openMissing.reportedAt)} by {s.openMissing.reportedBy?.fullName}. It cannot be asked for
            until the entry is closed.{' '}
            {canAny('stock.audit') && (
              <Link className="font-semibold underline" to={`/staff/missing?open=${s.openMissing.id}`}>
                Open the entry
              </Link>
            )}
          </Alert>
        ) : (
          canAny('stock.audit', 'searchroom.desk') && (
            <div className="flex justify-end">
              <Button variant="secondary" icon={AlertTriangle} onClick={() => setReporting(item)}>
                Report missing or misplaced
              </Button>
            </div>
          )
        )}

        <Card>
          <CardHeader
            title="Condition"
            description={s.condition ? `Now: ${CONDITIONS[s.condition]}` : 'Not yet noted'}
            actions={
              can('stock.audit') && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={ClipboardCheck}
                  onClick={() => setInspect({ condition: s.condition || 'good', notes: '' })}
                >
                  Note condition
                </Button>
              )
            }
          />
          {s.conditions.length ? (
            <ul className="divide-y divide-line">
              {s.conditions.map((c) => (
                <li key={c.id} className="flex gap-3 px-5 py-2.5 text-sm">
                  <StatusBadge
                    status={
                      ['damaged', 'poor'].includes(c.condition) ? 'failed' : c.condition === 'good' ? 'ok' : 'warning'
                    }
                    label={CONDITIONS[c.condition]}
                  />
                  <div className="min-w-0 flex-1">
                    <p>
                      {CONDITION_SOURCES[c.source]}
                      {c.notes ? `: ${c.notes}` : ''}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {fmtDateTime(c.createdAt)} · {c.recordedBy?.fullName}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No condition notes yet"
              description="Notes are made at the desk, in stocktakes and at inspections."
            />
          )}
        </Card>

        {s.missing.length > 0 && (
          <Card>
            <CardHeader title="Missing register" />
            <ul className="divide-y divide-line">
              {s.missing.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                  <span className="font-mono text-xs">{m.number}</span>
                  <span className="flex-1">
                    {MISSING_KINDS[m.kind]} · {fmtDate(m.reportedAt)}
                  </span>
                  <StatusBadge status={m.status} label={MISSING_STATUS[m.status]} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <Card>
        <CardHeader title="Seen in the search room" description="Who had the record at their seat, and when" />
        {s.seenBy.length ? (
          <ul className="divide-y divide-line">
            {s.seenBy.map((p) => (
              <li key={p.id} className="px-5 py-2.5 text-sm">
                <p className="font-semibold">
                  {canAny('searchers.register', 'searchers.approve', 'searchroom.desk') ? (
                    <Link className="hover:underline" to={`/staff/searchers/${p.userId}`}>
                      {p.user?.fullName}
                    </Link>
                  ) : (
                    p.user?.fullName
                  )}
                </p>
                <p className="text-xs text-ink-soft">
                  {fmtDateTime(p.issuedAt)} to{' '}
                  {p.returnedAt ? fmtDateTime(p.returnedAt).split(', ').pop() : 'still out'}
                  {p.conditionOut || p.conditionIn
                    ? ` · ${CONDITIONS[p.conditionOut] || '—'} out, ${CONDITIONS[p.conditionIn] || '—'} in`
                    : ''}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Not yet produced to a searcher" />
        )}
      </Card>

      <ReportMissingDialog item={reporting} onClose={() => setReporting(null)} />
      <Dialog
        open={Boolean(inspect)}
        onClose={() => setInspect(null)}
        title="Note the record's condition"
        description="After an inspection or conservation work."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInspect(null)}>
              Cancel
            </Button>
            <Button
              loading={note.isPending}
              onClick={() => note.mutate({ condition: inspect.condition, notes: inspect.notes || undefined })}
            >
              Save
            </Button>
          </>
        }
      >
        {inspect && (
          <div className="space-y-4">
            <Field label="Condition">
              <div className="flex flex-wrap gap-2">
                {Object.entries(CONDITIONS).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={inspect.condition === k}
                    onClick={() => setInspect({ ...inspect, condition: k })}
                    className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${inspect.condition === k ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line hover:bg-canvas'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Note">
              <Textarea
                rows={3}
                value={inspect.notes}
                onChange={(e) => setInspect({ ...inspect, notes: e.target.value })}
                maxLength={2000}
              />
            </Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}
