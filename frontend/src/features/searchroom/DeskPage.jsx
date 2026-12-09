/**
 * The search-room desk for a day: the visitors' book (sign searchers in with a valid ticket or pass, and out once
 * they hold no records), the records waiting to be fetched from the repository, the records out at the seats (no more
 * than three to a searcher), and restricted records awaiting the Archivist's approval. Issuing and returning a record
 * records its condition; a record that comes back damaged is reported to the Archivist at once.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenCheck, Clock, LogIn, LogOut, ShieldCheck, Undo2, UserPlus } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageLoader,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { ConditionDialog, RecordLabel, SearcherPicker } from './SearcherParts.jsx';
import { CONDITIONS, TICKET_KINDS, todayGh } from './labels.js';

const time = (v) => (v ? new Date(v).toISOString().slice(11, 16) : '');

/**
 * Signs a searcher in: find them, give a seat, and sign in (the server checks the ticket or pass).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function SignInDialog({ open, onClose }) {
  const [who, setWho] = useState(null);
  const [seat, setSeat] = useState('');
  const close = () => {
    setWho(null);
    setSeat('');
    onClose();
  };
  const signIn = useApiMutation(() => post(`/searchroom/searchers/${who.id}/sign-in`, { seat: seat || undefined }), {
    success: () => `${who.fullName} signed in`,
    invalidate: ['desk'],
    onSuccess: close,
  });
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Sign a searcher in"
      description="The searcher needs a Searcher's Ticket or Temporary Visitor's Pass paid for and valid today."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button icon={LogIn} disabled={!who} loading={signIn.isPending} onClick={() => signIn.mutate()}>
            Sign in
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {who ? (
          <div className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm">
            <span className="font-semibold">{who.fullName}</span>
            <Button size="sm" variant="ghost" onClick={() => setWho(null)}>
              Change
            </Button>
          </div>
        ) : (
          <SearcherPicker onPick={setWho} />
        )}
        <Field label="Seat" help="Optional">
          <Input value={seat} onChange={(e) => setSeat(e.target.value)} maxLength={40} placeholder="A3" />
        </Field>
        <p className="text-sm text-ink-soft">
          Not registered yet?{' '}
          <Link className="font-semibold text-brand-700 hover:underline" to="/staff/searchers?new=1">
            Register a walk-in searcher
          </Link>
        </p>
      </div>
    </Dialog>
  );
}

/**
 * A production in a desk list: the record, its location in the repository and who asked for it.
 *
 * @param {object} props
 * @param {object} props.p The production.
 * @param {import('react').ReactNode} [props.meta] Extra details.
 * @param {import('react').ReactNode} [props.actions] Buttons.
 * @returns {JSX.Element}
 */
function ProductionRow({ p, meta, actions }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="truncate">
          <RecordLabel item={p.item} />
        </p>
        <p className="text-xs text-ink-soft">
          <Link className="font-semibold text-brand-700 hover:underline" to={`/staff/searchers/${p.userId}`}>
            {p.user?.fullName}
          </Link>
          {p.item?.shelf?.name ? ` · ${p.item.shelf.name}` : ''}
          {meta ? <> · {meta}</> : null}
        </p>
      </div>
      <div className="flex gap-2">{actions}</div>
    </li>
  );
}

/**
 * Renders the desk.
 *
 * @returns {JSX.Element}
 */
export default function DeskPage() {
  const { can } = useCan();
  const [day, setDay] = useState(todayGh());
  const { data, isLoading, error, refetch } = useApi('desk', '/searchroom/desk', { day }, { refetchInterval: 30_000 });
  const [signingIn, setSigningIn] = useState(false);
  const [condition, setCondition] = useState(null);
  const [refusing, setRefusing] = useState(null);
  const [notFound, setNotFound] = useState(null);
  const reportNotFound = useApiMutation(
    () => post(`/searchroom/productions/${notFound.id}/not-found`, { note: reason.trim() || undefined }),
    {
      success: (r) => `Entered in the missing register as ${r.data.number}; the searcher has been told`,
      invalidate: ['desk', 'missing'],
      onSuccess: () => setNotFound(null),
    },
  );
  const [reason, setReason] = useState('');
  const desk = useApiMutation(({ id, action, body }) => post(`/searchroom/productions/${id}/${action}`, body), {
    success: (_, { action }) =>
      ({ issue: 'Record issued', return: 'Record returned', cancel: 'Cancelled', decision: 'Decision recorded' })[
        action
      ],
    invalidate: ['desk'],
    onSuccess: () => {
      setCondition(null);
      setRefusing(null);
      setReason('');
    },
  });
  const signOut = useApiMutation((v) => post(`/searchroom/visits/${v.id}/sign-out`), {
    success: (_, v) => `${v.user?.fullName} signed out`,
    invalidate: ['desk'],
  });

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const d = data.data;
  const today = day === todayGh();
  const outBy = (userId) => d.out.filter((p) => p.userId === userId).length;
  const inRoom = d.visits.filter((v) => !v.signedOutAt);
  const isIn = new Set(inRoom.map((v) => v.userId));

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Search room"
        description={`Records are fetched until ${d.lastRequestTime}; the room closes at ${d.closingTime}. No more than ${d.maxFilesOut} records at a seat.`}
        actions={
          <>
            <div className="w-44">
              <Input
                type="date"
                aria-label="Day"
                value={day}
                max={todayGh()}
                onChange={(e) => setDay(e.target.value || todayGh())}
              />
            </div>
            {can('searchroom.desk') && today && (
              <Button icon={UserPlus} onClick={() => setSigningIn(true)}>
                Sign a searcher in
              </Button>
            )}
          </>
        }
      />

      {d.pastClosing && d.out.length > 0 && (
        <Alert
          tone="danger"
          className="mb-5"
          title={`It is past closing time and ${d.out.length === 1 ? '1 record is' : `${d.out.length} records are`} still out`}
        >
          Collect them and check them back in before the searchers leave.
        </Alert>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['In the room', inRoom.length],
          ['Signed in today', d.visits.length],
          ['Waiting to be fetched', d.waiting.length],
          ['Out at the seats', d.out.length],
        ].map(([label, n]) => (
          <Card key={label} className="px-5 py-4">
            <p className="text-xs font-semibold text-ink-soft uppercase">{label}</p>
            <p className="mt-1 text-2xl font-extrabold">{n}</p>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {d.approvals.length > 0 && (
          <Card className="lg:col-span-2">
            <CardHeader
              title="Restricted records awaiting approval"
              description="Only the Archivist can allow a restricted record to be produced."
            />
            <ul className="divide-y divide-line">
              {d.approvals.map((p) => (
                <ProductionRow
                  key={p.id}
                  p={p}
                  meta={p.purpose ? `“${p.purpose}”` : `for ${fmtDate(p.forDate)}`}
                  actions={
                    can('access.approve') ? (
                      <>
                        <Button
                          size="sm"
                          icon={ShieldCheck}
                          onClick={() => desk.mutate({ id: p.id, action: 'decision', body: { action: 'approve' } })}
                        >
                          Approve
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setRefusing(p)}>
                          Refuse
                        </Button>
                      </>
                    ) : (
                      <Badge tone="amber">With the Archivist</Badge>
                    )
                  }
                />
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <CardHeader title="Waiting to be fetched" description="Approved for today or earlier" />
          {d.waiting.length ? (
            <ul className="divide-y divide-line">
              {d.waiting.map((p) => {
                const full = outBy(p.userId) >= d.maxFilesOut;
                return (
                  <ProductionRow
                    key={p.id}
                    p={p}
                    meta={
                      p.missing ? (
                        <span className="font-semibold text-red-700">in the missing register</span>
                      ) : !isIn.has(p.userId) ? (
                        'not signed in'
                      ) : full ? (
                        `already has ${d.maxFilesOut} out`
                      ) : p.forDate < day ? (
                        `asked for ${fmtDate(p.forDate)}`
                      ) : null
                    }
                    actions={
                      can('searchroom.desk') && (
                        <>
                          <Button
                            size="sm"
                            icon={BookOpenCheck}
                            disabled={!isIn.has(p.userId) || full || p.missing}
                            onClick={() => setCondition({ production: p, action: 'issue' })}
                          >
                            Issue
                          </Button>
                          {!p.missing && (
                            <Button
                              size="sm"
                              variant="ghost"
                              title="The record is not in its place"
                              onClick={() => {
                                setReason('');
                                setNotFound(p);
                              }}
                            >
                              Not found
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => desk.mutate({ id: p.id, action: 'cancel' })}>
                            Cancel
                          </Button>
                        </>
                      )
                    }
                  />
                );
              })}
            </ul>
          ) : (
            <EmptyState title="Nothing waiting" description="Records searchers ask for appear here." />
          )}
        </Card>

        <Card>
          <CardHeader title="Out at the seats" />
          {d.out.length ? (
            <ul className="divide-y divide-line">
              {d.out.map((p) => (
                <ProductionRow
                  key={p.id}
                  p={p}
                  meta={
                    <>
                      <Clock className="inline h-3 w-3" aria-hidden />{' '}
                      {p.issuedAt.slice(0, 10) < todayGh() ? (
                        <span className="font-semibold text-red-700">
                          not returned since {fmtDate(p.issuedAt)} {time(p.issuedAt)}
                        </span>
                      ) : (
                        <>since {time(p.issuedAt)}</>
                      )}
                      {p.conditionOut ? `, ${CONDITIONS[p.conditionOut].toLowerCase()}` : ''}
                    </>
                  }
                  actions={
                    can('searchroom.desk') && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Undo2}
                        onClick={() => setCondition({ production: p, action: 'return' })}
                      >
                        Return
                      </Button>
                    )
                  }
                />
              ))}
            </ul>
          ) : (
            <EmptyState title="No records out" />
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Visitors' book" description={fmtDate(day)} />
          {d.visits.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line text-left text-xs text-ink-soft uppercase">
                  <tr>
                    <th className="px-5 py-2">Searcher</th>
                    <th className="px-3 py-2">Ticket or pass</th>
                    <th className="px-3 py-2">Seat</th>
                    <th className="px-3 py-2">In</th>
                    <th className="px-3 py-2">Out</th>
                    <th className="px-3 py-2">Records out</th>
                    <th className="px-5 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.visits.map((v) => (
                    <tr key={v.id}>
                      <td className="px-5 py-2 font-semibold">
                        <Link className="hover:underline" to={`/staff/searchers/${v.userId}`}>
                          {v.user?.fullName}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-mono text-xs">{v.ticket?.number}</span>{' '}
                        <span className="text-xs text-ink-soft">{TICKET_KINDS[v.ticket?.kind]}</span>
                      </td>
                      <td className="px-3 py-2">{v.seat || '—'}</td>
                      <td className="px-3 py-2">{time(v.signedInAt)}</td>
                      <td className="px-3 py-2">
                        {v.signedOutAt ? time(v.signedOutAt) : <Badge tone="green">In</Badge>}
                      </td>
                      <td className="px-3 py-2">{v.signedOutAt ? '' : outBy(v.userId)}</td>
                      <td className="px-5 py-2 text-right">
                        {!v.signedOutAt && can('searchroom.desk') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={LogOut}
                            disabled={outBy(v.userId) > 0}
                            title={outBy(v.userId) ? 'Take back the records first' : undefined}
                            onClick={() => signOut.mutate(v)}
                          >
                            Sign out
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Nobody has signed in" description={today ? 'Sign searchers in as they arrive.' : ''} />
          )}
        </Card>
      </div>

      <Dialog
        open={Boolean(notFound)}
        onClose={() => setNotFound(null)}
        title="Record not found in the repository"
        description={
          notFound ? `${notFound.item?.archivalReference || ''} ${notFound.item?.title || ''}`.trim() : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setNotFound(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={reportNotFound.isPending} onClick={() => reportNotFound.mutate()}>
              Report missing
            </Button>
          </>
        }
      >
        <p className="mb-4 text-sm">
          The searcher&apos;s request is cancelled and they are told; the record goes into the missing register for the
          Archivist.
        </p>
        <Field label="Where you looked" help="Optional">
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
        </Field>
      </Dialog>
      <SignInDialog open={signingIn} onClose={() => setSigningIn(false)} />
      <ConditionDialog
        target={condition}
        busy={desk.isPending}
        onClose={() => setCondition(null)}
        onConfirm={(body) => desk.mutate({ id: condition.production.id, action: condition.action, body })}
      />
      <Dialog
        open={Boolean(refusing)}
        onClose={() => setRefusing(null)}
        title="Refuse this record"
        description="The searcher is told the reason."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRefusing(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={desk.isPending}
              onClick={() =>
                desk.mutate({ id: refusing.id, action: 'decision', body: { action: 'refuse', reason: reason.trim() } })
              }
            >
              Refuse
            </Button>
          </>
        }
      >
        <Field label="Reason" required>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
        </Field>
      </Dialog>
    </div>
  );
}
