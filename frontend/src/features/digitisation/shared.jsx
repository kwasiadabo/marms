/**
 * Labels and small pieces shared by the digitisation pages: progress bar, status words, batch actions, quality
 * checks and the pickers for library items and capture operators.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { useApi } from '../../lib/query.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { Input, Select, StatusBadge } from '../../components/ui/index.js';

export const PRIORITIES = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

export const BATCH_STATUSES = {
  planned: 'Planned',
  in_progress: 'Capturing',
  processing: 'Processing',
  quality_review: 'Quality review',
  rework_required: 'Rework needed',
  approved: 'Passed review',
  completed: 'Completed',
  failed: 'Failed',
};

export const ENTRY_STATUSES = {
  pending: 'Not captured',
  captured: 'Captured',
  qa_passed: 'Passed',
  qa_failed: 'Failed',
  rework: 'Rework',
  skipped: 'Skipped',
};

/** Batch actions: button label, style, and the note asked for (when one is needed). */
export const BATCH_ACTIONS = {
  start: { label: 'Start capture', tone: 'primary' },
  submit_capture: { label: 'Send for processing', tone: 'primary' },
  processing_complete: { label: 'Send for quality review', tone: 'primary' },
  request_rework: { label: 'Ask for rework', tone: 'secondary', note: 'What needs to be redone?' },
  approve: { label: 'Pass the batch', tone: 'primary' },
  complete: { label: 'Complete the batch', tone: 'primary' },
  fail: { label: 'Fail the batch', tone: 'danger', note: 'Why did the batch fail?' },
};

/** What each batch action does, shown before it is confirmed. */
export const BATCH_ACTION_HELP = {
  start: 'The items move to the Digitisation stage. Upload each item’s scans, then record it as captured.',
  submit_capture: 'Scans are then fixed until quality review is finished or rework is asked for.',
  processing_complete: 'Reviewers are told the batch is ready. You cannot review your own batch.',
  approve: 'Every item has passed or been skipped.',
  complete:
    'Each captured item goes for approval, or back to cataloguing if its description is incomplete. Skipped items go back to cataloguing.',
};

export const QA_CHECKS = {
  completeness: 'All pages present',
  orientation: 'Right way up and straight',
  pageOrder: 'Pages in order',
  colour: 'Colour and tone',
  resolution: 'Resolution',
  focus: 'In focus',
  fileNaming: 'Files named correctly',
};

/**
 * Renders a batch, entry or project status with the digitisation wording.
 *
 * @param {object} props
 * @param {string} props.status Status code.
 * @returns {JSX.Element}
 */
export function DigStatus({ status }) {
  const label = BATCH_STATUSES[status] || ENTRY_STATUSES[status];
  return <StatusBadge status={status} label={label} />;
}

/**
 * Compact progress bar with its percentage, announced to screen readers.
 *
 * @param {object} props
 * @param {number} props.value Percentage complete, 0 to 100.
 * @returns {JSX.Element}
 */
export function Progress({ value }) {
  return (
    <div className="flex items-center gap-2" role="img" aria-label={`${value}% complete`}>
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${value}%` }} />
      </div>
      <span className="text-xs tabular-nums text-ink-soft">{value}%</span>
    </div>
  );
}

/**
 * Searches library items that can be digitised (registered, being catalogued or at the Digitisation stage) and
 * reports the one picked.
 *
 * @param {object} props
 * @param {(item: object) => void} props.onPick Called with the item.
 * @param {string[]} [props.exclude] Item ids to leave out.
 * @returns {JSX.Element}
 */
export function ItemPicker({ onPick, exclude = [] }) {
  const [q, setQ] = useState('');
  const debounced = useDebounce(q, 250);
  const { data, isFetching } = useApi(
    ['dig-item-search', debounced],
    '/items',
    { q: debounced, pageSize: 20 },
    {
      enabled: debounced.trim().length >= 2,
    },
  );
  const rows = (data?.data || []).filter(
    (i) => ['registered', 'cataloguing', 'digitisation'].includes(i.status) && !exclude.includes(i.id),
  );
  return (
    <div>
      <Input
        aria-label="Find an item by reference code or title"
        placeholder="Reference code or title"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {debounced.trim().length >= 2 && (
        <ul className="mt-2 max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {rows.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-canvas"
                onClick={() => {
                  onPick(i);
                  setQ('');
                }}
              >
                <span className="min-w-0">
                  <span className="font-mono text-xs text-accent-700">{i.referenceCode}</span>{' '}
                  <span className="truncate">{i.title}</span>
                </span>
                <StatusBadge status={i.status} />
              </button>
            </li>
          ))}
          {!rows.length && (
            <li className="px-3 py-2 text-sm text-ink-soft">
              {isFetching ? 'Searching…' : 'No items found that can be digitised.'}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * Chooses a capture operator among the staff who can capture.
 *
 * @param {object} props
 * @param {string} props.value Selected user id.
 * @param {(id: string) => void} props.onChange Called with the new id ('' for none).
 * @returns {JSX.Element}
 */
export function OperatorSelect({ value, onChange }) {
  const { data } = useApi('dig-operators', '/digitisation/operators');
  return (
    <Select value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="Not assigned yet">
      {(data?.data || []).map((u) => (
        <option key={u.id} value={u.id}>
          {u.fullName}
        </option>
      ))}
    </Select>
  );
}
