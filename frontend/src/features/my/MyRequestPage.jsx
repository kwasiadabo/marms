/**
 * One of a member's requests: what was asked, the library's reply, the booked visit time or the delivered copy to
 * download, the messages, and cancelling while it is still open.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { download } from '../../lib/api.js';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  ErrorState,
  PageLoader,
  StatusBadge,
} from '../../components/ui/index.js';
import { fmtDateTime } from '../../utils/format.js';
import { REQUEST_TYPES, ITEM_TYPES } from '../items/labels.js';
import { RequestSummary, MessageThread } from '../requests/RequestParts.jsx';

/**
 * Renders the request page.
 *
 * @returns {JSX.Element}
 */
export default function MyRequestPage() {
  const { id } = useParams();
  const [cancelling, setCancelling] = useState(false);
  const { data, isLoading, error, refetch } = useApi(['my-request', id], `/requests/${id}`);
  const inval = [['my-request', id], 'my-requests'];
  const cancel = useApiMutation(() => post(`/requests/${id}/cancel`, {}), {
    success: 'Request cancelled',
    invalidate: inval,
    onSuccess: () => setCancelling(false),
  });
  if (isLoading) return <PageLoader />;
  if (error)
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <ErrorState error={error} onRetry={refetch} />
      </div>
    );
  const r = data.data;
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <Link to="/my" className="text-sm font-semibold text-brand-700 hover:underline">
          ← My requests
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold">
            {REQUEST_TYPES[r.type]} {r.referenceNumber}
          </h1>
          <StatusBadge status={r.status} />
          {r.availableActions.includes('cancel') && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setCancelling(true)}>
              Cancel request
            </Button>
          )}
        </div>
      </div>
      {r.type === 'visit' && r.status === 'approved' && r.scheduledFor && (
        <Alert tone="success" title="Your visit is booked">
          {fmtDateTime(r.scheduledFor)}. Bring an identity document. Items are issued and returned at the desk.
        </Alert>
      )}
      {r.status === 'submitted' && (
        <Alert tone="info">The archive has received your request and will reply by email and here.</Alert>
      )}
      {r.hasDeliveredCopy && (
        <Alert tone="success" title="Your copy is ready">
          <Button className="mt-2" size="sm" icon={Download} onClick={() => download(`/requests/${id}/copy`)}>
            Download {r.deliveredFilename}
          </Button>
        </Alert>
      )}
      <RequestSummary request={r} />
      {r.requestItems.length > 0 && (
        <Card>
          <CardHeader title="Records" />
          <ul className="divide-y divide-line">
            {r.requestItems.map((ri) => (
              <li key={ri.id} className="px-5 py-3 text-sm">
                <Link to={`/items/${ri.item.id}`} className="font-semibold text-brand-700 hover:underline">
                  {ri.item.title}
                </Link>
                <span className="ml-2 text-xs text-ink-soft">
                  {ri.item.referenceCode} · {ITEM_TYPES[ri.item.itemType]}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <MessageThread request={r} invalidate={inval} />
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        title="Cancel this request?"
        description="The archive will be told. You can make a new request at any time."
        confirmLabel="Cancel request"
        tone="danger"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      />
    </div>
  );
}
