/**
 * One searcher: their application (approved, rejected, suspended or reinstated by the Archivist), their Searcher's
 * Tickets and Temporary Visitor's Passes (issued here, paid for at the Cashier), their visits, and the records they
 * have asked for, with a way to ask for a record on their behalf at the desk.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Ban, Check, IdCard, LogIn, Pencil, Ticket, X } from 'lucide-react';
import { useApi, useApiMutation, post, put } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { useInstitution } from '../../store/institution.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  MetaList,
  PageLoader,
  StatusBadge,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { ProfileFields, RecordLabel, RecordPicker, profileReady, profileValues } from './SearcherParts.jsx';
import {
  ID_TYPES,
  PRODUCTION_STATUS,
  SEARCHER_CATEGORIES,
  SEARCHER_STATUS,
  TICKET_KINDS,
  TICKET_KIND_HELP,
  TICKET_STATUS,
  cedis,
  ticketFee,
  firstRequestDay,
} from './labels.js';

const DECISIONS = {
  approve: { label: 'Approve', icon: Check, from: ['pending'] },
  reject: { label: 'Do not approve', icon: X, from: ['pending'], note: true, variant: 'secondary' },
  suspend: { label: 'Suspend', icon: Ban, from: ['approved'], note: true, variant: 'secondary' },
  reinstate: { label: 'Reinstate', icon: Check, from: ['suspended'] },
};

/**
 * Renders the searcher's page.
 *
 * @returns {JSX.Element}
 */
export default function SearcherPage() {
  const { id } = useParams();
  const { can, canAny } = useCan();
  const { fees, lastRequestTime } = useInstitution();
  const { data, isLoading, error, refetch } = useApi(['searcher', id], `/searchroom/searchers/${id}`);
  const [decision, setDecision] = useState(null);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(null);
  const [errors, setErrors] = useState({});
  const [cancelling, setCancelling] = useState(null);
  const [asking, setAsking] = useState(null);
  const [forDate, setForDate] = useState(() => firstRequestDay(lastRequestTime));
  const inv = [['searcher', id], 'searchers', 'desk', 'payments-due'];

  const decide = useApiMutation(
    ({ action, note: n }) => post(`/searchroom/searchers/${id}/decision`, { action, note: n || undefined }),
    { success: 'Decision recorded', invalidate: inv, onSuccess: () => setDecision(null) },
  );
  const saveProfile = useApiMutation((body) => put(`/searchroom/searchers/${id}/profile`, body), {
    success: 'Application saved',
    invalidate: inv,
    onSuccess: () => setEditing(null),
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const issue = useApiMutation((kind) => post(`/searchroom/searchers/${id}/tickets`, { kind }), {
    success: (r) => `${r.data.number} issued: the searcher pays ${cedis(r.data.fee)} at the Cashier`,
    invalidate: inv,
  });
  const cancelTicket = useApiMutation(({ t, reason }) => post(`/searchroom/tickets/${t.id}/cancel`, { reason }), {
    success: 'Cancelled',
    invalidate: inv,
    onSuccess: () => setCancelling(null),
  });
  const signIn = useApiMutation(() => post(`/searchroom/searchers/${id}/sign-in`, {}), {
    success: 'Signed in',
    invalidate: inv,
  });
  const ask = useApiMutation((item) => post(`/searchroom/searchers/${id}/productions`, { itemId: item.id, forDate }), {
    success: (r) =>
      r.data.status === 'awaiting_approval' ? 'Restricted record: sent to the Archivist for approval' : 'Requested',
    invalidate: inv,
    onSuccess: () => setAsking(null),
  });

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const s = data.data;
  const p = s.searcherProfile;
  const status = p?.status;
  const actions = Object.entries(DECISIONS).filter(([, d]) => d.from.includes(status));

  return (
    <div className="max-w-5xl">
      <PageHeader
        breadcrumbs={[{ label: 'Searchers', to: '/staff/searchers' }, { label: s.fullName }]}
        title={s.fullName}
        meta={
          <>
            {p && <StatusBadge status={status} label={SEARCHER_STATUS[status]} />}
            {s.validTicket && (
              <Badge tone="green">
                {TICKET_KINDS[s.validTicket.kind]} valid until {fmtDate(s.validTicket.validUntil)}
              </Badge>
            )}
            {s.signedIn && <Badge tone="brand">In the search room</Badge>}
          </>
        }
        actions={
          <>
            {can('searchers.approve') &&
              actions.map(([action, d]) => (
                <Button
                  key={action}
                  icon={d.icon}
                  variant={d.variant || 'primary'}
                  onClick={() => {
                    if (!d.note) return decide.mutate({ action });
                    setNote('');
                    setDecision(action);
                  }}
                  loading={decide.isPending && !d.note}
                >
                  {d.label}
                </Button>
              ))}
            {can('searchroom.desk') && s.validTicket && !s.signedIn && (
              <Button variant="secondary" icon={LogIn} loading={signIn.isPending} onClick={() => signIn.mutate()}>
                Sign in
              </Button>
            )}
          </>
        }
      />

      {!p && <Alert tone="info">This person has an account but has not applied to use the archives.</Alert>}
      {p?.decisionNote && (
        <Alert tone={status === 'approved' ? 'info' : 'warning'} className="mb-5" title="Note on the decision">
          {p.decisionNote}
        </Alert>
      )}

      {p && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader
              title="Application"
              actions={
                can('searchers.register') && (
                  <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(profileValues(p))}>
                    Change
                  </Button>
                )
              }
            />
            <CardBody>
              <MetaList
                items={[
                  { label: 'Category', value: SEARCHER_CATEGORIES[p.category] },
                  { label: 'Nationality', value: p.nationality },
                  { label: 'Identity', value: `${ID_TYPES[p.idType] || ''} ${p.idNumber || ''}`.trim() },
                  { label: 'Phone', value: p.phone },
                  { label: 'Email', value: s.hasEmail ? s.email : 'None (registered at the desk)' },
                  { label: 'Institution', value: p.institution },
                  { label: 'Address', value: p.address },
                  { label: 'Purpose', value: p.purpose, wide: true },
                  { label: 'Decided', value: p.decidedAt ? fmtDateTime(p.decidedAt) : null },
                ]}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Tickets and passes"
              description="Issued here and paid for at the Cashier; usable once paid."
            />
            <CardBody className="space-y-4">
              {status === 'approved' && can('searchers.register') && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {['pass', 'ticket'].map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      disabled={issue.isPending}
                      onClick={() => issue.mutate(kind)}
                      className="rounded-lg border border-line p-3 text-left hover:border-brand-400 hover:bg-brand-50"
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        {kind === 'ticket' ? <IdCard className="h-4 w-4" /> : <Ticket className="h-4 w-4" />}
                        Issue a {TICKET_KINDS[kind]}
                      </span>
                      <span className="block text-xs text-ink-soft">
                        {TICKET_KIND_HELP[kind]} · {cedis(ticketFee(fees, kind, p.category))}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {s.tickets.length ? (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {s.tickets.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs font-semibold">{t.number}</p>
                        <p className="text-xs text-ink-soft">
                          {TICKET_KINDS[t.kind]} · {cedis(t.fee)} ·{' '}
                          {t.validFrom === t.validUntil
                            ? fmtDate(t.validFrom)
                            : `${fmtDate(t.validFrom)} to ${fmtDate(t.validUntil)}`}
                        </p>
                      </div>
                      <StatusBadge status={t.status} label={TICKET_STATUS[t.status]} />
                      {t.status !== 'cancelled' && can('searchers.approve') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setNote('');
                            setCancelling(t);
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">None yet.</p>
              )}
            </CardBody>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader
              title="Records asked for"
              actions={
                <>
                  {canAny('stock.audit', 'audit.read') && (
                    <Button size="sm" variant="ghost" to={`/staff/history?userId=${id}`}>
                      Full history
                    </Button>
                  )}
                  {can('searchroom.desk') && status === 'approved' && (
                    <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
                      Ask for a record
                    </Button>
                  )}
                </>
              }
            />
            {s.productions.length ? (
              <ul className="divide-y divide-line">
                {s.productions.map((pr) => (
                  <li key={pr.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                      <RecordLabel item={pr.item} />
                    </span>
                    <span className="text-xs text-ink-soft">{fmtDate(pr.forDate)}</span>
                    <StatusBadge status={pr.status} label={PRODUCTION_STATUS[pr.status]} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No records asked for yet" />
            )}
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader title="Visits" />
            {s.visits.length ? (
              <ul className="divide-y divide-line">
                {s.visits.map((v) => (
                  <li key={v.id} className="flex gap-4 px-5 py-2 text-sm">
                    <span className="w-40">{fmtDate(v.signedInAt)}</span>
                    <span className="text-ink-soft">
                      {fmtDateTime(v.signedInAt).split(', ').pop()} to{' '}
                      {v.signedOutAt ? fmtDateTime(v.signedOutAt).split(', ').pop() : 'still in'}
                      {v.seat ? ` · seat ${v.seat}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No visits yet" />
            )}
          </Card>
        </div>
      )}

      <Dialog
        open={Boolean(decision)}
        onClose={() => setDecision(null)}
        title={decision ? DECISIONS[decision].label : ''}
        description="The searcher is told the reason."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDecision(null)}>
              Cancel
            </Button>
            <Button
              disabled={note.trim().length < 3}
              loading={decide.isPending}
              onClick={() => decide.mutate({ action: decision, note: note.trim() })}
            >
              {decision ? DECISIONS[decision].label : ''}
            </Button>
          </>
        }
      >
        <Field label="Reason" required>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </Field>
      </Dialog>

      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        size="lg"
        title="Change the application"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              loading={saveProfile.isPending}
              disabled={!editing || !profileReady(editing)}
              onClick={() => {
                setErrors({});
                saveProfile.mutate(editing);
              }}
            >
              Save
            </Button>
          </>
        }
      >
        {editing && <ProfileFields values={editing} onChange={setEditing} errors={errors} />}
      </Dialog>

      <Dialog
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        title={`Cancel ${cancelling?.number || ''}`}
        description="A paid ticket that is cancelled is not refunded here; void the payment at the Cashier if needed."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelling(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              disabled={note.trim().length < 3}
              loading={cancelTicket.isPending}
              onClick={() => cancelTicket.mutate({ t: cancelling, reason: note.trim() })}
            >
              Cancel it
            </Button>
          </>
        }
      >
        <Field label="Reason" required>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </Field>
      </Dialog>

      <Dialog
        open={Boolean(asking)}
        onClose={() => setAsking(null)}
        title="Ask for a record"
        description="Open records go straight to the desk list; restricted records wait for the Archivist; closed records cannot be produced."
      >
        <div className="space-y-4">
          <Field label="For">
            <Input
              type="date"
              min={firstRequestDay(lastRequestTime)}
              value={forDate}
              onChange={(e) => setForDate(e.target.value)}
            />
          </Field>
          <Field label="Record">
            <RecordPicker onPick={(item) => ask.mutate(item)} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
