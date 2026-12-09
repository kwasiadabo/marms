/**
 * The Cashier: tickets, passes and approved requests waiting to be paid, with a button to receive each one in cash or
 * by Mobile Money; other payments; the day's takings by method and by purpose, with receipts to print and a way to
 * void a payment recorded in error; and the fees list, which an administrator can change.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Printer, Receipt } from 'lucide-react';
import { useApi, useApiMutation, post, put } from '../../lib/query.js';
import { api } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { useInstitution } from '../../store/institution.js';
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
  Tabs,
} from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { REQUEST_TYPES } from '../items/labels.js';
import {
  MOMO_NETWORKS,
  PAYMENT_METHODS,
  PAYMENT_PURPOSES,
  SEARCHER_CATEGORIES,
  TICKET_KINDS,
  cedis,
  todayGh,
} from '../searchroom/labels.js';
import { PaymentDialog } from './PaymentDialog.jsx';

const time = (v) => new Date(v).toISOString().slice(11, 16);

/**
 * What is waiting to be paid.
 *
 * @param {object} props
 * @param {(target: object) => void} props.onReceive Opens the payment dialog.
 * @returns {JSX.Element}
 */
function Due({ onReceive }) {
  const { data, isLoading, error, refetch } = useApi('payments-due', '/payments/due', null, {
    refetchInterval: 30_000,
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const { tickets, requests } = data.data;
  const row = (key, who, what, amount, target) => (
    <li key={key} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{who}</p>
        <p className="text-xs text-ink-soft">{what}</p>
      </div>
      <span className="w-28 text-right text-base font-bold">{cedis(amount)}</span>
      <Button size="sm" onClick={() => onReceive(target)}>
        Receive
      </Button>
    </li>
  );
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Tickets and passes" description="Issued at the desk; usable once paid" />
        {tickets.length ? (
          <ul className="divide-y divide-line">
            {tickets.map((t) =>
              row(t.id, t.user?.fullName, `${TICKET_KINDS[t.kind]} ${t.number}`, t.fee, {
                refType: 'ticket',
                refId: t.id,
                title: `${TICKET_KINDS[t.kind]} ${t.number}`,
                payer: t.user?.fullName,
                amount: Number(t.fee),
              }),
            )}
          </ul>
        ) : (
          <EmptyState title="Nothing waiting" />
        )}
      </Card>
      <Card>
        <CardHeader title="Requests" description="Copies, certification and research, priced when approved" />
        {requests.length ? (
          <ul className="divide-y divide-line">
            {requests.map((r) =>
              row(
                r.id,
                r.requester?.fullName,
                <>
                  <Link className="text-brand-700 hover:underline" to={`/staff/requests/${r.id}`}>
                    {r.referenceNumber}
                  </Link>{' '}
                  · {REQUEST_TYPES[r.type]}
                  {r.quoteNote ? ` · ${r.quoteNote}` : ''}
                </>,
                r.quoteAmount,
                {
                  refType: 'request',
                  refId: r.id,
                  title: `${REQUEST_TYPES[r.type]} ${r.referenceNumber}`,
                  payer: r.requester?.fullName,
                  amount: Number(r.quoteAmount),
                },
              ),
            )}
          </ul>
        ) : (
          <EmptyState title="Nothing waiting" />
        )}
      </Card>
    </div>
  );
}

/**
 * The takings for a day.
 *
 * @returns {JSX.Element}
 */
function Takings() {
  const { can } = useCan();
  const [day, setDay] = useState(todayGh());
  const [voiding, setVoiding] = useState(null);
  const [reason, setReason] = useState('');
  const { data, isLoading, error, refetch } = useApi('takings', '/payments/takings', { day });
  const voidIt = useApiMutation(({ id }) => post(`/payments/${id}/void`, { reason: reason.trim() }), {
    success: (_, p) => `Receipt ${p.receiptNumber} voided`,
    invalidate: ['takings', 'payments-due'],
    onSuccess: () => setVoiding(null),
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const t = data.data;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44 shrink-0">
          <Input
            type="date"
            className="w-44"
            value={day}
            max={todayGh()}
            onChange={(e) => setDay(e.target.value || todayGh())}
          />
        </div>
        <Button variant="secondary" icon={Printer} onClick={() => window.print()}>
          Print the day&apos;s takings
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card className="px-5 py-4">
          <p className="text-xs font-semibold text-ink-soft uppercase">Total, {fmtDate(day)}</p>
          <p className="mt-1 text-2xl font-extrabold">{cedis(t.total)}</p>
        </Card>
        {Object.entries(PAYMENT_METHODS).map(([k, label]) => (
          <Card key={k} className="px-5 py-4">
            <p className="text-xs font-semibold text-ink-soft uppercase">{label}</p>
            <p className="mt-1 text-2xl font-extrabold">{cedis(t.byMethod[k] || 0)}</p>
          </Card>
        ))}
      </div>
      {Object.keys(t.byPurpose).length > 0 && (
        <p className="text-sm text-ink-soft">
          {Object.entries(t.byPurpose)
            .map(([k, v]) => `${PAYMENT_PURPOSES[k]} ${cedis(v)}`)
            .join(' · ')}
        </p>
      )}
      <Card>
        {t.payments.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-xs text-ink-soft uppercase">
                <tr>
                  <th className="px-5 py-2">Receipt</th>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Payer</th>
                  <th className="px-3 py-2">For</th>
                  <th className="px-3 py-2">Method</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">By</th>
                  <th className="px-5 py-2 print:hidden" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {t.payments.map((p) => (
                  <tr key={p.id} className={p.voidedAt ? 'text-ink-soft line-through' : ''}>
                    <td className="px-5 py-2 font-mono text-xs">
                      <Link className="text-brand-700 hover:underline" to={`/staff/receipts/${p.id}`}>
                        {p.receiptNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{time(p.receivedAt)}</td>
                    <td className="px-3 py-2">{p.payerName}</td>
                    <td className="px-3 py-2">{p.description || PAYMENT_PURPOSES[p.purpose]}</td>
                    <td className="px-3 py-2">
                      {p.method === 'momo' ? `${MOMO_NETWORKS[p.momoNetwork]} ${p.momoReference}` : 'Cash'}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">{cedis(p.amount)}</td>
                    <td className="px-3 py-2">{p.receivedBy?.fullName}</td>
                    <td className="px-5 py-2 text-right print:hidden">
                      {p.voidedAt ? (
                        <Badge tone="neutral">Void</Badge>
                      ) : (
                        can('payments.void') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setReason('');
                              setVoiding(p);
                            }}
                          >
                            Void
                          </Button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Receipt} title="No payments on this day" />
        )}
      </Card>
      <Dialog
        open={Boolean(voiding)}
        onClose={() => setVoiding(null)}
        title={`Void receipt ${voiding?.receiptNumber || ''}`}
        description="For a payment recorded in error. The receipt stays in the takings, marked void, and what it paid for goes back to unpaid."
        footer={
          <>
            <Button variant="secondary" onClick={() => setVoiding(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={voidIt.isPending}
              onClick={() => voidIt.mutate(voiding)}
            >
              Void
            </Button>
          </>
        }
      >
        <Field label="Reason" required>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
        </Field>
      </Dialog>
    </div>
  );
}

const FEE_ROWS = [
  ['copyA4', 'Photocopy, A4, per page'],
  ['copyA3', 'Photocopy, A3, per page'],
  ['bindingCombSmall', 'Comb binding, up to 20 pages'],
  ['bindingCombLarge', 'Comb binding, 21 to 50 pages'],
  ['bindingFull', 'Full binding'],
  ['authentication', 'Authentication of a document'],
];

/**
 * The fees list; an administrator can change it, giving a reason.
 *
 * @returns {JSX.Element}
 */
function Fees() {
  const { can } = useCan();
  const inst = useInstitution();
  const [edit, setEdit] = useState(null);
  const [reason, setReason] = useState('');
  const save = useApiMutation(() => put('/settings/fees.schedule', { value: edit, reason }), {
    success: 'Fees saved; they apply to new tickets and requests',
    onSuccess: async () => {
      setEdit(null);
      const r = await api.get('/settings/public');
      inst.setFromSettings(r.data.data);
    },
  });
  const fees = edit || inst.fees;
  if (!fees) return <PageLoader />;
  const num = (path) => ({
    type: 'number',
    min: 0,
    step: '0.5',
    className: 'w-28 text-right',
    disabled: !edit,
    value: path.length === 1 ? fees[path[0]] : fees[path[0]][path[1]],
    onChange: (e) => {
      const n = Number(e.target.value);
      setEdit(
        path.length === 1 ? { ...edit, [path[0]]: n } : { ...edit, [path[0]]: { ...edit[path[0]], [path[1]]: n } },
      );
    },
  });
  return (
    <div className="max-w-3xl space-y-5">
      <Card>
        <CardHeader
          title="Search-room fees"
          description="By category of searcher, in Ghana cedis"
          actions={
            can('settings.manage') &&
            !edit && (
              <Button size="sm" variant="secondary" onClick={() => setEdit(structuredClone(inst.fees))}>
                Change fees
              </Button>
            )
          }
        />
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs text-ink-soft uppercase">
            <tr>
              <th className="px-5 py-2">Category</th>
              <th className="px-3 py-2 text-right">{TICKET_KINDS.ticket} (a year)</th>
              <th className="px-5 py-2 text-right">{TICKET_KINDS.pass} (a day)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {Object.entries(SEARCHER_CATEGORIES).map(([k, label]) => (
              <tr key={k}>
                <td className="px-5 py-2">{label}</td>
                <td className="px-3 py-2 text-right">
                  {edit ? <Input {...num(['searcherTicket', k])} /> : cedis(fees.searcherTicket[k])}
                </td>
                <td className="px-5 py-2 text-right">
                  {edit ? <Input {...num(['visitorPass', k])} /> : cedis(fees.visitorPass[k])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card>
        <CardHeader title="Copies and certification" />
        <table className="w-full text-sm">
          <tbody className="divide-y divide-line">
            {FEE_ROWS.map(([k, label]) => (
              <tr key={k}>
                <td className="px-5 py-2">{label}</td>
                <td className="px-5 py-2 text-right">{edit ? <Input {...num([k])} /> : cedis(fees[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {edit && (
        <Card className="space-y-4 p-5">
          <Alert tone="warning">New fees apply to tickets, passes and requests priced from now on.</Alert>
          <Field label="Reason for the change" required help="For example the Management Committee decision and date">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button disabled={reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>
              Save fees
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/**
 * Renders the Cashier page.
 *
 * @returns {JSX.Element}
 */
export default function CashierPage() {
  const navigate = useNavigate();
  const { can } = useCan();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || (can('payments.receive') ? 'due' : 'takings');
  const [receiving, setReceiving] = useState(null);
  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Cashier"
        description="Payments received in cash or by Mobile Money, each with a numbered receipt."
        actions={
          can('payments.receive') && (
            <Button
              variant="secondary"
              icon={Plus}
              onClick={() => setReceiving({ title: 'A payment not listed under To be paid' })}
            >
              Other payment
            </Button>
          )
        }
      />
      <Tabs
        className="mb-5"
        value={tab}
        onChange={(v) => setParams({ tab: v }, { replace: true })}
        tabs={[
          { value: 'due', label: 'To be paid', hidden: !can('payments.receive') },
          { value: 'takings', label: 'Takings' },
          { value: 'fees', label: 'Fees' },
        ]}
      />
      {tab === 'due' && <Due onReceive={setReceiving} />}
      {tab === 'takings' && <Takings />}
      {tab === 'fees' && <Fees />}
      <PaymentDialog
        target={receiving}
        onClose={() => setReceiving(null)}
        onPaid={(p) => {
          setReceiving(null);
          navigate(`/staff/receipts/${p.id}`);
        }}
      />
    </div>
  );
}
