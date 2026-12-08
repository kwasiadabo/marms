/**
 * The searcher's own search-room panel on their home page: the application to use the archives (made once, then
 * approved by the Archivist), their Searcher's Ticket or Temporary Visitor's Pass and whether it is paid for, and
 * the records they have asked to see, which they can cancel until they are fetched.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, IdCard } from 'lucide-react';
import { useApi, useApiMutation, put, del } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
import { useInstitution } from '../../store/institution.js';
import { Alert, Button, Card, CardBody, CardHeader, Skeleton, StatusBadge } from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { ProfileFields, RecordLabel, profileReady, profileValues } from '../searchroom/SearcherParts.jsx';
import { PRODUCTION_STATUS, TICKET_KINDS, cedis, ticketFee } from '../searchroom/labels.js';

/**
 * Renders the panel.
 *
 * @returns {JSX.Element}
 */
export function MySearchRoom() {
  const inst = useInstitution();
  const { data, isLoading } = useApi('my-searchroom', '/searchroom/me');
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const apply = useApiMutation((body) => put('/searchroom/me/profile', body), {
    success: 'Application sent to the Archivist',
    invalidate: ['my-searchroom'],
    onSuccess: () => setForm(null),
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const cancel = useApiMutation((id) => del(`/searchroom/me/productions/${id}`), {
    success: 'Cancelled',
    invalidate: ['my-searchroom'],
  });
  if (isLoading) return <Skeleton className="mt-6 h-40" />;
  const me = data?.data;
  const p = me?.searcherProfile;
  const unpaid = me?.tickets?.find((t) => t.status === 'awaiting_payment');
  const current = me?.productions?.filter((x) => ['awaiting_approval', 'approved', 'issued'].includes(x.status)) || [];
  const past = me?.productions?.filter((x) => !current.includes(x)).slice(0, 10) || [];

  if (form)
    return (
      <Card className="mt-8">
        <CardHeader
          title="Apply to use the archives"
          description="The Archivist reviews each application. Bring the identity document on your first visit."
        />
        <CardBody>
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              setErrors({});
              apply.mutate(form);
            }}
          >
            <ProfileFields values={form} onChange={setForm} errors={errors} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setForm(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={apply.isPending} disabled={!profileReady(form)}>
                Send application
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    );

  return (
    <Card className="mt-8">
      <CardHeader title="The search room" description={inst.openingHours || undefined} />
      <CardBody className="space-y-4">
        {!p && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              To consult records at Manhyia, or see digitised images online, apply for a Searcher&apos;s Ticket.
            </p>
            <Button icon={IdCard} onClick={() => setForm(profileValues(null))}>
              Apply
            </Button>
          </div>
        )}
        {p?.status === 'pending' && (
          <Alert tone="info" icon={Clock} title="Your application is with the Archivist">
            You will be told when it is approved.{' '}
            <button className="font-semibold underline" onClick={() => setForm(profileValues(p))}>
              Change it
            </button>
          </Alert>
        )}
        {p?.status === 'rejected' && (
          <Alert tone="warning" title="Your application was not approved">
            {p.decisionNote}{' '}
            <button className="font-semibold underline" onClick={() => setForm(profileValues(p))}>
              Apply again
            </button>
          </Alert>
        )}
        {p?.status === 'suspended' && (
          <Alert tone="danger" title="Your use of the search room is suspended">
            {p.decisionNote}
          </Alert>
        )}
        {p?.status === 'approved' &&
          (me.validTicket ? (
            <Alert
              tone="success"
              icon={CheckCircle2}
              title={`${TICKET_KINDS[me.validTicket.kind]} ${me.validTicket.number}`}
            >
              Valid until {fmtDate(me.validTicket.validUntil)}. You can see digitised images of open records online.
            </Alert>
          ) : unpaid ? (
            <Alert
              tone="warning"
              title={`${TICKET_KINDS[unpaid.kind]} ${unpaid.number}: please pay ${cedis(unpaid.fee)}`}
            >
              Pay at the Cashier in cash or by Mobile Money; it can be used once paid.
            </Alert>
          ) : (
            <Alert tone="brand" title="Your application is approved">
              Collect a Searcher&apos;s Ticket ({cedis(ticketFee(inst.fees, 'ticket', p.category))} a year) or a
              Temporary Visitor&apos;s Pass ({cedis(ticketFee(inst.fees, 'pass', p.category))} a day) at the search-room
              desk.
            </Alert>
          ))}

        {p?.status === 'approved' && (
          <div>
            <h3 className="text-sm font-bold">Records asked for</h3>
            <p className="text-xs text-ink-soft">
              Open a record in the catalogue to ask for it. Records are fetched until {inst.lastRequestTime}; you may
              have {inst.maxFilesOut} at your seat at a time.
            </p>
            {current.length + past.length === 0 ? (
              <p className="mt-2 text-sm text-ink-soft">
                None yet.{' '}
                <Link className="font-semibold text-brand-700 hover:underline" to="/search">
                  Find records
                </Link>
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                {[...current, ...past].map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                      <RecordLabel item={x.item} />
                    </span>
                    <span className="text-xs text-ink-soft">{fmtDate(x.forDate)}</span>
                    <StatusBadge status={x.status} label={PRODUCTION_STATUS[x.status]} />
                    {['awaiting_approval', 'approved'].includes(x.status) && (
                      <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate(x.id)}>
                        Cancel
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
