/**
 * Pieces shared by the staff and member request pages: the summary of what was asked, and the message thread.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Lock } from 'lucide-react';
import { useApiMutation, post } from '../../lib/query.js';
import { BINDING, cedis } from '../searchroom/labels.js';
import { Button, Card, CardBody, CardHeader, MetaList, Textarea, Checkbox } from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { REQUEST_TYPES } from '../items/labels.js';

const TIMES = { morning: 'Morning', afternoon: 'Afternoon', any: 'Any time' };

/**
 * Lists what the member asked for.
 *
 * @param {object} props
 * @param {object} props.request The request.
 * @returns {JSX.Element}
 */
export function RequestSummary({ request: r }) {
  return (
    <Card>
      <CardHeader title={REQUEST_TYPES[r.type]} />
      <CardBody>
        <MetaList
          items={[
            { label: 'Subject', value: r.subject, wide: true },
            { label: 'Purpose', value: r.purpose, wide: true },
            {
              label: 'Preferred day',
              value: r.preferredDate && `${fmtDate(r.preferredDate)} (${TIMES[r.preferredTime] || 'Any time'})`,
            },
            { label: 'Booked for', value: r.scheduledFor && fmtDateTime(r.scheduledFor) },
            { label: 'Pages or parts wanted', value: r.copyDetails, wide: true },
            { label: 'Format', value: r.type === 'copy' ? r.copyFormat?.toUpperCase() : null },
            {
              label: 'Pages',
              value:
                r.pagesA4 || r.pagesA3
                  ? [r.pagesA4 ? `${r.pagesA4} A4` : '', r.pagesA3 ? `${r.pagesA3} A3` : ''].filter(Boolean).join(', ')
                  : null,
            },
            { label: 'Binding', value: r.binding && r.binding !== 'none' ? BINDING[r.binding] : null },
            {
              label: 'Price',
              value:
                r.quoteAmount !== null && r.quoteAmount !== undefined
                  ? `${cedis(r.quoteAmount)}${r.quoteNote ? ` (${r.quoteNote})` : ''}`
                  : null,
            },
            {
              label: 'Payment',
              value:
                r.quoteAmount > 0
                  ? r.paidAt
                    ? `Paid ${fmtDateTime(r.paidAt)}`
                    : 'Not paid yet: pay at the Cashier'
                  : null,
            },
            { label: 'Message', value: r.message, wide: true },
            { label: 'Submitted', value: fmtDateTime(r.createdAt) },
            { label: 'Handled by', value: r.handledBy?.fullName },
          ]}
        />
        {r.staffResponse && (
          <div className="mt-4 rounded-lg bg-brand-50 p-3 text-sm">
            <p className="text-xs font-bold uppercase tracking-wide text-brand-800">Reply from the archive</p>
            <p className="mt-1 whitespace-pre-line">{r.staffResponse}</p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/**
 * The conversation on a request, with a box for a new message while the request is open. Staff can mark a message as
 * an internal note, which the member never sees.
 *
 * @param {object} props
 * @param {object} props.request The request with its messages and available actions.
 * @param {boolean} [props.staff] Whether the viewer is staff.
 * @param {Array<*>} props.invalidate Query keys to refresh after sending.
 * @returns {JSX.Element}
 */
export function MessageThread({ request: r, staff = false, invalidate }) {
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const send = useApiMutation((b) => post(`/requests/${r.id}/messages`, b), {
    success: 'Message sent',
    invalidate,
    onSuccess: () => {
      setBody('');
      setInternal(false);
    },
  });
  const canSend = r.availableActions.includes('message') || (staff && internal);
  return (
    <Card>
      <CardHeader title="Messages" />
      <CardBody className="space-y-3">
        {r.messages.length === 0 && <p className="text-sm text-ink-soft">No messages yet.</p>}
        {r.messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-lg p-3 text-sm ${m.internal ? 'bg-amber-50' : m.author?.userType === 'staff' ? 'bg-brand-50' : 'bg-canvas'}`}
          >
            <p className="text-xs font-semibold text-ink-soft">
              {m.author?.fullName}
              {m.author?.userType === 'staff' && !staff ? ' (library)' : ''} · {fmtDateTime(m.createdAt)}
              {m.internal && (
                <span className="ml-1 inline-flex items-center gap-1 text-amber-800">
                  <Lock className="h-3 w-3" /> internal note
                </span>
              )}
            </p>
            <p className="mt-1 whitespace-pre-line">{m.body}</p>
          </div>
        ))}
        {(r.availableActions.includes('message') || staff) && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              send.mutate({ body, internal });
            }}
          >
            <Textarea
              rows={3}
              aria-label="New message"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={staff ? 'Write to the searcher, or an internal note…' : 'Write to the archive…'}
              maxLength={4000}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {staff ? (
                <Checkbox
                  label="Internal note (staff only)"
                  checked={internal}
                  onChange={(e) => setInternal(e.target.checked)}
                />
              ) : (
                <span />
              )}
              <Button type="submit" size="sm" loading={send.isPending} disabled={!body.trim() || !canSend}>
                {internal ? 'Add note' : 'Send'}
              </Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
