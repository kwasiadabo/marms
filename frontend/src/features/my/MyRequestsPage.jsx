/**
 * A member's own requests, newest first, with links to make a new one.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { useApi } from '../../lib/query.js';
import { useAuth } from '../../store/auth.js';
import { Button, EmptyState, ErrorState, Skeleton, StatusBadge } from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { REQUEST_TYPES } from '../items/labels.js';
import { MySearchRoom } from './MySearchRoom.jsx';

/**
 * Renders the member's requests.
 *
 * @returns {JSX.Element}
 */
export default function MyRequestsPage() {
  const user = useAuth((s) => s.user);
  const { data, isLoading, error, refetch } = useApi('my-requests', '/requests/mine', { pageSize: 100 });
  useEffect(() => {
    document.title = 'My requests';
  }, []);
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <p className="label-eyebrow">My account</p>
      <h1 className="mt-1 text-3xl font-extrabold">Welcome, {user.fullName.split(' ')[0]}</h1>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button to="/search">Find records</Button>
        <Button variant="secondary" to="/request?type=enquiry">
          Ask a question
        </Button>
        <Button variant="ghost" to="/account">
          Account and password
        </Button>
      </div>
      <MySearchRoom />
      <h2 className="mt-10 text-xl font-extrabold">My requests</h2>
      {error && <ErrorState error={error} onRetry={refetch} />}
      {isLoading && <Skeleton className="mt-4 h-40" />}
      {data && data.data.length === 0 && (
        <EmptyState
          icon={Inbox}
          title="No requests yet"
          description="Open a record to book a visit or ask for a copy, or send us a question."
        />
      )}
      <ul className="mt-4 space-y-3">
        {data?.data.map((r) => (
          <li key={r.id}>
            <Link
              to={`/my/requests/${r.id}`}
              className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-line p-4 hover:border-brand-300"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {REQUEST_TYPES[r.type]}
                  {r.subject
                    ? `: ${r.subject}`
                    : r.itemCount
                      ? ` (${r.itemCount} record${r.itemCount === 1 ? '' : 's'})`
                      : ''}
                </p>
                <p className="text-xs text-ink-soft">
                  {r.referenceNumber} · sent {fmtDate(r.createdAt)}
                  {r.scheduledFor ? ` · booked for ${fmtDateTime(r.scheduledFor)}` : ''}
                </p>
              </div>
              <StatusBadge status={r.status} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
