/**
 * Staff dashboard: how many items are at each stage, and the work waiting for the signed-in person, which depends on
 * their role: items to catalogue (including items returned for changes), to scan or to approve, requests waiting
 * for an answer, today's reading-room visits and scans whose processing failed.
 *
 * @author Kwasi Adabo Boakye
 */

import { Link } from 'react-router-dom';
import { BookOpen, ScanLine, BadgeCheck, Inbox, CalendarDays, AlertTriangle, Globe } from 'lucide-react';
import { useApi } from '../../lib/query.js';
import { useAuth } from '../../store/auth.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { StatCard } from '../../components/feedback/StatCard.jsx';
import { Card, CardHeader, ErrorState, PageLoader, StatusBadge, Alert } from '../../components/ui/index.js';
import { fmtDateTime, relative } from '../../utils/format.js';
import { ITEM_TYPES } from '../items/labels.js';

/**
 * A card listing the items waiting at one stage.
 *
 * @param {object} props
 * @param {string} props.title Heading.
 * @param {string} props.description Explanation.
 * @param {object[]} props.items Items, longest waiting first.
 * @param {string} props.more Link to the full list.
 * @returns {JSX.Element}
 */
function Queue({ title, description, items, more }) {
  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        actions={
          <Link to={more} className="text-sm font-semibold text-brand-700 hover:underline">
            See all
          </Link>
        }
      />
      {items.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-ink-soft">Nothing waiting.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i.id}>
              <Link to={`/staff/items/${i.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-canvas">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{i.title}</p>
                  <p className="text-xs text-ink-soft">
                    {i.referenceCode} · {ITEM_TYPES[i.itemType]} · waiting since {relative(i.updatedAt)}
                  </p>
                  {i.returnNote && i.status === 'cataloguing' && (
                    <p className="truncate text-xs text-amber-800">Returned: {i.returnNote}</p>
                  )}
                </div>
                <StatusBadge status={i.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * Renders the dashboard.
 *
 * @returns {JSX.Element}
 */
export default function DashboardPage() {
  const user = useAuth((s) => s.user);
  const canManageUsers = useAuth((s) => s.can('users.manage'));
  const { data, isLoading, error, refetch } = useApi('dashboard', '/dashboard');
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const d = data.data;
  const c = d.itemCounts;
  const open = d.openRequests || {};
  return (
    <div>
      <PageHeader title={`Welcome, ${user.fullName.split(' ')[0]}`} description="What is waiting for you today." />
      {d.failedScans > 0 && (
        <Alert tone="warning" icon={AlertTriangle} className="mb-6" title="Scans need attention">
          {d.failedScans} scan{d.failedScans === 1 ? '' : 's'} failed processing or the malware scan. Open the item to
          retry or remove {d.failedScans === 1 ? 'it' : 'them'}.
        </Alert>
      )}
      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard
          label="Being described"
          value={(c.registered || 0) + (c.cataloguing || 0)}
          icon={BookOpen}
          to="/staff/items?status=cataloguing"
        />
        <StatCard
          label="Being digitised"
          value={c.digitisation || 0}
          icon={ScanLine}
          tone="blue"
          to="/staff/items?status=digitisation"
        />
        <StatCard
          label="Awaiting approval"
          value={c.awaiting_approval || 0}
          icon={BadgeCheck}
          tone="accent"
          to="/staff/items?status=awaiting_approval"
        />
        <StatCard
          label="On the public portal"
          value={c.published || 0}
          icon={Globe}
          to="/staff/items?status=published"
        />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {d.queues.approval && (
          <Queue
            title="To approve"
            description="Check the finding aids and scans, then approve or return with a note."
            items={d.queues.approval}
            more="/staff/items?status=awaiting_approval"
          />
        )}
        {d.queues.cataloguing && (
          <Queue
            title="To describe"
            description="Newly registered records and records returned for changes."
            items={d.queues.cataloguing}
            more="/staff/items?status=cataloguing"
          />
        )}
        {d.queues.digitisation && (
          <Queue
            title="To scan"
            description="Upload the scans, check the OCR, then mark digitisation finished."
            items={d.queues.digitisation}
            more="/staff/items?status=digitisation"
          />
        )}
        {d.recordings && (
          <Card>
            <CardHeader
              title="Recordings"
              description="Transcription in Twi and translation into English."
              actions={
                <Link to="/staff/recordings" className="text-sm font-semibold text-brand-700 hover:underline">
                  See all
                </Link>
              }
            />
            <div className="grid grid-cols-3 gap-3 px-5 pb-5">
              {[
                ['mine', 'My work', d.recordings.mine],
                ['review', 'To review', d.recordings.toReview],
                ['awaiting_transcriber', 'To assign', d.recordings.unassigned],
              ]
                .filter(([, , n]) => n !== null)
                .map(([view, label, n]) => (
                  <Link
                    key={view}
                    to={`/staff/recordings?view=${view}`}
                    className="rounded-lg border border-line p-3 text-center hover:bg-canvas"
                  >
                    <p className="text-2xl font-extrabold">{n}</p>
                    <p className="text-xs text-ink-soft">{label}</p>
                  </Link>
                ))}
            </div>
          </Card>
        )}
        {d.accessions && (
          <Card>
            <CardHeader
              title="Accessions"
              description="Transfers and donations received, from recording to records in the catalogue."
              actions={
                <Link to="/staff/accessions" className="text-sm font-semibold text-brand-700 hover:underline">
                  See all
                </Link>
              }
            />
            <div className="grid grid-cols-3 gap-3 px-5 pb-5">
              {[
                ['submitted', 'To approve'],
                ['queried', 'Queried back'],
                ['approved', 'Records to make'],
              ].map(([s, label]) => (
                <Link
                  key={s}
                  to={`/staff/accessions?status=${s}`}
                  className="rounded-lg border border-line p-3 text-center hover:bg-canvas"
                >
                  <p className="text-2xl font-extrabold">{d.accessions[s] || 0}</p>
                  <p className="text-xs text-ink-soft">{label}</p>
                </Link>
              ))}
            </div>
          </Card>
        )}
        {d.openRequests && (
          <Card>
            <CardHeader
              title="Requests from the public"
              actions={
                <Link
                  to="/staff/requests?status=submitted"
                  className="text-sm font-semibold text-brand-700 hover:underline"
                >
                  See all
                </Link>
              }
            />
            <div className="grid grid-cols-3 gap-3 px-5 pb-4">
              {[
                ['visit', 'Visits'],
                ['copy', 'Copies'],
                ['enquiry', 'Enquiries'],
              ].map(([t, label]) => (
                <Link
                  key={t}
                  to={`/staff/requests?type=${t}&status=submitted`}
                  className="rounded-lg border border-line p-3 text-center hover:bg-canvas"
                >
                  <p className="text-2xl font-extrabold">{open[t] || 0}</p>
                  <p className="text-xs text-ink-soft">{label} waiting</p>
                </Link>
              ))}
            </div>
            <div className="border-t border-line px-5 py-4">
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <CalendarDays className="h-4 w-4" /> Today&apos;s visits
              </p>
              {d.todaysVisits.length === 0 ? (
                <p className="text-sm text-ink-soft">No visits booked today.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.todaysVisits.map((v) => (
                    <li key={v.id}>
                      <Link to={`/staff/requests/${v.id}`} className="text-brand-700 hover:underline">
                        {fmtDateTime(v.scheduledFor)} · {v.requester?.fullName} ({v.referenceNumber})
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        )}
        {canManageUsers &&
          !d.queues.approval &&
          !d.queues.cataloguing &&
          !d.queues.digitisation &&
          !d.openRequests &&
          !d.accessions &&
          !d.recordings && (
            <Card>
              <CardHeader title="Administration" description="Use the menu to manage accounts, roles and settings." />
              <div className="px-5 pb-5">
                <Link
                  to="/staff/users"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline"
                >
                  <Inbox className="h-4 w-4" /> Manage users
                </Link>
              </div>
            </Card>
          )}
      </div>
    </div>
  );
}
