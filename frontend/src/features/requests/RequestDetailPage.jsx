/**
 * Staff page for one request: what was asked, the items involved (with issue and return in the reading room for a
 * visit), the decisions available now and the message thread.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Download, Upload } from 'lucide-react';
import { api, download } from '../../lib/api.js';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Dialog,
  ErrorState,
  Field,
  Input,
  PageLoader,
  StatusBadge,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDateTime } from '../../utils/format.js';
import { REQUEST_TYPES, ITEM_TYPES } from '../items/labels.js';
import { RequestSummary, MessageThread } from './RequestParts.jsx';
import { cedis } from '../searchroom/labels.js';

/**
 * Combines a preferred day and time of day into a suggested booking time.
 *
 * @param {object} r The request.
 * @returns {string} Value for a datetime-local input.
 */
function suggestedTime(r) {
  if (!r.preferredDate) return '';
  return `${r.preferredDate}T${r.preferredTime === 'afternoon' ? '13:00' : '09:30'}`;
}

/**
 * Renders the request page.
 *
 * @returns {JSX.Element}
 */
export default function RequestDetailPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useApi(['request', id], `/requests/${id}`);
  const [dialog, setDialog] = useState(null);
  const [text, setText] = useState('');
  const [when, setWhen] = useState('');
  const [quote, setQuote] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [file, setFile] = useState(null);
  const inval = [['request', id], 'requests', 'dashboard'];
  /**
   * Closes the decision dialog and clears its fields.
   */
  const close = () => {
    setDialog(null);
    setText('');
    setFile(null);
    setQuote('');
    setQuoteNote('');
  };
  const act = useApiMutation(({ path, body }) => post(`/requests/${id}/${path}`, body), {
    success: 'Request updated',
    invalidate: inval,
    onSuccess: close,
  });
  const deliver = useApiMutation(
    () => {
      const fd = new FormData();
      fd.append('file', file);
      if (text) fd.append('response', text);
      return api.post(`/requests/${id}/deliver`, fd).then((r) => r.data);
    },
    { success: 'Copy delivered', invalidate: inval, onSuccess: close },
  );
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const r = data.data;
  const has = (a) => r.availableActions.includes(a);
  const outstanding = r.requestItems.filter((ri) => ri.issuedAt && !ri.returnedAt).length;
  const dialogs = {
    approve: {
      title:
        r.type === 'visit'
          ? 'Approve and book the visit'
          : r.type === 'research'
            ? 'Accept the research request and send a quote'
            : `Approve the ${REQUEST_TYPES[r.type].toLowerCase()} request`,
      confirm: r.type === 'visit' ? 'Book visit' : 'Approve',
      run: () =>
        act.mutate({
          path: 'approve',
          body: {
            response: text || undefined,
            scheduledFor: r.type === 'visit' ? new Date(when).toISOString() : undefined,
            quoteAmount: quote !== '' ? Number(quote) : undefined,
            quoteNote: quoteNote || undefined,
          },
        }),
      blocked: (r.type === 'visit' && !when) || (r.type === 'research' && !(Number(quote) >= 0 && quote !== '')),
    },
    decline: {
      title: 'Decline the request',
      confirm: 'Decline',
      run: () => act.mutate({ path: 'decline', body: { response: text } }),
      blocked: text.trim().length < 3,
    },
    answer: {
      title: 'Answer the enquiry',
      confirm: 'Send answer',
      run: () => act.mutate({ path: 'complete', body: { response: text } }),
      blocked: text.trim().length < 3,
    },
    complete: {
      title: 'Mark the visit completed',
      confirm: 'Complete',
      run: () => act.mutate({ path: 'complete', body: { response: text || undefined } }),
      blocked: outstanding > 0,
    },
    deliver: {
      title: 'Deliver the copy',
      confirm: 'Deliver',
      run: () => deliver.mutate(),
      blocked: !file,
    },
  };
  const d = dialog ? dialogs[dialog] : null;
  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: 'Requests', to: '/staff/requests' }, { label: r.referenceNumber }]}
        eyebrow={`${r.referenceNumber} · ${REQUEST_TYPES[r.type]}`}
        title={r.subject || `${REQUEST_TYPES[r.type]} from ${r.requester.fullName}`}
        meta={
          <>
            <StatusBadge status={r.status} />
            {r.quoteAmount > 0 &&
              (r.paidAt ? (
                <Badge tone="green">Paid {cedis(r.quoteAmount)}</Badge>
              ) : (
                <Badge tone="amber">Awaiting payment {cedis(r.quoteAmount)}</Badge>
              ))}
          </>
        }
        actions={
          <>
            {has('approve') && (
              <Button
                size="sm"
                onClick={() => {
                  setWhen(suggestedTime(r));
                  setDialog('approve');
                }}
              >
                {r.type === 'visit' ? 'Approve and book' : 'Accept'}
              </Button>
            )}
            {has('answer') && (
              <Button size="sm" onClick={() => setDialog('answer')}>
                Answer
              </Button>
            )}
            {has('deliver') && (
              <Button size="sm" icon={Upload} onClick={() => setDialog('deliver')}>
                Deliver the copy
              </Button>
            )}
            {has('complete') && (
              <Button size="sm" onClick={() => setDialog('complete')}>
                Visit completed
              </Button>
            )}
            {has('decline') && (
              <Button size="sm" variant="secondary" onClick={() => setDialog('decline')}>
                Decline
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <RequestSummary request={r} />
          {r.requestItems.length > 0 && (
            <Card>
              <CardHeader
                title="Records"
                description={
                  r.type === 'visit'
                    ? 'Record each record as it is handed to the reader and when it comes back.'
                    : undefined
                }
              />
              <ul className="divide-y divide-line">
                {r.requestItems.map((ri) => (
                  <li key={ri.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <Link to={`/staff/items/${ri.item.id}`} className="font-semibold text-brand-700 hover:underline">
                        {ri.item.title}
                      </Link>
                      <p className="text-xs text-ink-soft">
                        {ri.item.referenceCode} · {ITEM_TYPES[ri.item.itemType]}
                        {ri.item.callNumber ? ` · ${ri.item.callNumber}` : ''}
                        {ri.item.shelf ? ` · Location: ${ri.item.shelf.name}` : ''}
                      </p>
                      {ri.issuedAt && (
                        <p className="text-xs text-ink-soft">
                          Issued {fmtDateTime(ri.issuedAt)} by {ri.issuedBy?.fullName}
                          {ri.returnedAt && ` · returned ${fmtDateTime(ri.returnedAt)} to ${ri.returnedBy?.fullName}`}
                        </p>
                      )}
                    </div>
                    {has('issue') && !ri.issuedAt && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={act.isPending}
                        onClick={() => act.mutate({ path: `items/${ri.item.id}/issue` })}
                      >
                        Issue
                      </Button>
                    )}
                    {has('issue') && ri.issuedAt && !ri.returnedAt && (
                      <Button
                        size="sm"
                        loading={act.isPending}
                        onClick={() => act.mutate({ path: `items/${ri.item.id}/return` })}
                      >
                        Record return
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {r.hasDeliveredCopy && (
            <Card>
              <CardBody className="flex items-center justify-between gap-3 text-sm">
                <span>
                  Delivered copy: <strong>{r.deliveredFilename}</strong>
                </span>
                <Button size="sm" variant="secondary" icon={Download} onClick={() => download(`/requests/${id}/copy`)}>
                  Download
                </Button>
              </CardBody>
            </Card>
          )}
        </div>
        <aside className="space-y-6">
          <Card>
            <CardHeader title="Searcher" />
            <CardBody className="space-y-1 text-sm">
              <p className="font-semibold">{r.requester.fullName}</p>
              <p className="text-ink-soft">{r.requester.email}</p>
              {r.requester.phone && <p className="text-ink-soft">{r.requester.phone}</p>}
              {r.requester.affiliation && <p className="text-ink-soft">{r.requester.affiliation}</p>}
            </CardBody>
          </Card>
          <MessageThread request={r} staff invalidate={inval} />
        </aside>
      </div>
      <Dialog
        open={Boolean(d)}
        onClose={close}
        title={d?.title}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant={dialog === 'decline' ? 'danger' : 'primary'}
              disabled={d?.blocked}
              loading={act.isPending || deliver.isPending}
              onClick={() => d.run()}
            >
              {d?.confirm}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {dialog === 'approve' && r.type === 'visit' && (
            <Field
              label="Date and time of the visit"
              required
              help={r.preferredDate ? 'Suggested from what the searcher asked for' : undefined}
            >
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </Field>
          )}
          {dialog === 'approve' && ['copy', 'certification', 'research'].includes(r.type) && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
              <Field
                label="Price (GH¢)"
                required={r.type === 'research'}
                help={r.type === 'research' ? undefined : 'Leave empty to price from the fees list'}
              >
                <Input type="number" min="0" step="0.01" value={quote} onChange={(e) => setQuote(e.target.value)} />
              </Field>
              <Field label="What the price covers">
                <Input value={quoteNote} onChange={(e) => setQuoteNote(e.target.value)} maxLength={1000} />
              </Field>
            </div>
          )}
          {dialog === 'deliver' && r.quoteAmount > 0 && !r.paidAt && (
            <Alert tone="warning">
              This request has not been paid for yet. It can be delivered once the Cashier records the payment.
            </Alert>
          )}
          {dialog === 'complete' && outstanding > 0 && (
            <Alert tone="warning">
              {outstanding} item{outstanding === 1 ? ' has' : 's have'} not been returned yet.
            </Alert>
          )}
          {dialog === 'deliver' && (
            <Field label="The copy" required help="PDF, JPEG, PNG or TIFF. It is checked for malware.">
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff"
                onChange={(e) => setFile(e.target.files[0] || null)}
                className="block w-full text-sm"
              />
            </Field>
          )}
          <Field
            label={
              dialog === 'decline'
                ? 'Reason (shown to the searcher)'
                : dialog === 'answer'
                  ? 'Your answer'
                  : 'Note for the searcher (optional)'
            }
            required={['decline', 'answer'].includes(dialog)}
          >
            <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
