/**
 * A receipt, laid out to print on A5 or A4: the archive's name and address, receipt number, payer, what was paid
 * for, the amount, the method (with the MoMo network and transaction ID) and who received it. A voided receipt is
 * marked VOID with the reason. Staff and the payer can open it.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../../lib/query.js';
import { useInstitution } from '../../store/institution.js';
import { Button, ErrorState, PageLoader } from '../../components/ui/index.js';
import { fmtDateTime } from '../../utils/format.js';
import { MOMO_NETWORKS, PAYMENT_METHODS, PAYMENT_PURPOSES, cedis } from '../searchroom/labels.js';

/**
 * Renders the receipt.
 *
 * @returns {JSX.Element}
 */
export default function ReceiptPage() {
  const { id } = useParams();
  const inst = useInstitution();
  const { data, isLoading, error, refetch } = useApi(['receipt', id], `/payments/${id}`);
  const p = data?.data;
  useEffect(() => {
    if (p) document.title = `Receipt ${p.receiptNumber}`;
  }, [p]);
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const rows = [
    ['Received from', p.payerName],
    ['For', p.description || PAYMENT_PURPOSES[p.purpose]],
    ['Paid by', PAYMENT_METHODS[p.method]],
    ...(p.method === 'momo'
      ? [
          ['Network', MOMO_NETWORKS[p.momoNetwork]],
          ['Transaction ID', p.momoReference],
        ]
      : []),
    ['Received by', p.receivedBy?.fullName],
    ['Date', fmtDateTime(p.receivedAt)],
  ];
  return (
    <div className="mx-auto max-w-xl py-6">
      <div className="mb-4 flex justify-end print:hidden">
        <Button icon={Printer} onClick={() => window.print()}>
          Print
        </Button>
      </div>
      <article className="relative overflow-hidden rounded-xl border border-line bg-white p-8 print:border-0 print:p-0">
        {p.voidedAt && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="-rotate-12 rounded-lg border-4 border-red-600 px-6 py-1 text-6xl font-black text-red-600/70">
              VOID
            </span>
          </div>
        )}
        <header className="flex items-start gap-4 border-b-2 border-accent-500 pb-4">
          <img src="/brand/logo.png" alt="" className="h-14 w-auto" />
          <div>
            <h1 className="text-xl font-extrabold">{inst.name}</h1>
            <p className="text-xs text-ink-soft">{inst.address || inst.tagline}</p>
          </div>
        </header>
        <div className="mt-5 flex items-baseline justify-between">
          <h2 className="text-lg font-bold tracking-wide uppercase">Official receipt</h2>
          <p className="font-mono text-sm font-semibold">{p.receiptNumber}</p>
        </div>
        <dl className="mt-4 divide-y divide-line text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-6 py-2">
              <dt className="text-ink-soft">{k}</dt>
              <dd className="text-right font-medium">{v || '—'}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex items-center justify-between rounded-lg bg-night px-5 py-4 text-white">
          <span className="text-sm">Amount</span>
          <span className="text-2xl font-extrabold text-accent-300">{cedis(p.amount)}</span>
        </div>
        {p.voidedAt && (
          <p className="mt-4 text-sm text-red-700">
            Voided {fmtDateTime(p.voidedAt)} by {p.voidedBy?.fullName}: {p.voidReason}
          </p>
        )}
        <p className="mt-6 text-center text-xs text-ink-soft">Please keep this receipt.</p>
      </article>
    </div>
  );
}
