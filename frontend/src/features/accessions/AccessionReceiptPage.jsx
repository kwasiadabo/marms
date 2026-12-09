/**
 * The acknowledgement given to a depositing body or donor for an approved accession, laid out to print on A4: the
 * archive's name, the accession number, from whom and on what authority it came, the lines taken into custody (and
 * any refused), and space for both sides to sign. Printing it is recorded in the audit trail.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { useApi } from '../../lib/query.js';
import { useInstitution } from '../../store/institution.js';
import { Button, ErrorState, PageLoader } from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { ACCESSION_METHODS } from './labels.js';

/**
 * Renders the acknowledgement.
 *
 * @returns {JSX.Element}
 */
export default function AccessionReceiptPage() {
  const { id } = useParams();
  const inst = useInstitution();
  const { data, isLoading, error, refetch } = useApi(['accession-receipt', id], `/accessions/${id}/receipt`);
  const a = data?.data;
  useEffect(() => {
    if (a) document.title = `Acknowledgement ${a.number}`;
  }, [a]);
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const accepted = a.lines.filter((l) => l.status === 'accepted');
  const refused = a.lines.filter((l) => l.status === 'rejected');
  const rows = [
    ['Accession number', a.number],
    ['Title', a.title],
    ['How it came', ACCESSION_METHODS[a.method]],
    ['Received from', a.depositingBody?.name || a.donorName],
    ['Date received', fmtDate(a.receivedDate)],
    ['Authority', a.authority],
    ['Extent', [a.extent, a.quantity && `${a.quantity} boxes or bundles`].filter(Boolean).join(', ')],
    ['Dates covered', a.dateRange],
    ['Conditions set by the depositor', a.accessConditions],
  ];
  return (
    <div className="mx-auto max-w-3xl py-6">
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <Button variant="secondary" to={`/staff/accessions/${a.id}`}>
          Back to the accession
        </Button>
        <Button icon={Printer} onClick={() => window.print()}>
          Print
        </Button>
      </div>
      <article className="rounded-xl border border-line bg-white p-10 text-sm print:border-0 print:p-0">
        <header className="flex items-start gap-4 border-b-2 border-accent-500 pb-4">
          <img src="/brand/logo.png" alt="" className="h-14 w-auto" />
          <div>
            <h1 className="text-xl font-extrabold">{inst.name}</h1>
            <p className="text-xs text-ink-soft">{inst.address || inst.tagline}</p>
          </div>
        </header>
        <div className="mt-6 flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-bold tracking-wide uppercase">Acknowledgement of records received</h2>
          <p className="font-mono font-semibold">{a.number}</p>
        </div>
        <dl className="mt-4 divide-y divide-line">
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="grid grid-cols-3 gap-4 py-2">
                <dt className="text-ink-soft">{k}</dt>
                <dd className="col-span-2 font-medium">{v}</dd>
              </div>
            ))}
        </dl>

        <h3 className="mt-6 mb-2 font-bold">Taken into the custody of the archives ({accepted.length})</h3>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-line text-left text-ink-soft">
              <th className="w-8 py-1.5">#</th>
              <th className="py-1.5">Description</th>
              <th className="w-20 py-1.5">Box</th>
              <th className="w-28 py-1.5">Their reference</th>
              <th className="w-24 py-1.5">Dates</th>
            </tr>
          </thead>
          <tbody>
            {accepted.map((l) => (
              <tr key={l.id} className="border-b border-line/60 align-top">
                <td className="py-1.5">{l.lineNumber}</td>
                <td className="py-1.5">
                  {l.description}
                  {l.quantity > 1 ? ` (${l.quantity} vols)` : ''}
                </td>
                <td className="py-1.5">{l.boxNumber}</td>
                <td className="py-1.5">{l.formerReference}</td>
                <td className="py-1.5">{l.dateRange}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {refused.length > 0 && (
          <>
            <h3 className="mt-5 mb-2 font-bold">Not taken in, and returned ({refused.length})</h3>
            <ul className="list-disc pl-5 text-xs">
              {refused.map((l) => (
                <li key={l.id}>
                  {l.lineNumber}. {l.description}
                </li>
              ))}
            </ul>
          </>
        )}

        <p className="mt-6 text-xs text-ink-soft">
          The archives will keep these records safely and make them available to searchers under the archive&apos;s
          rules and any conditions set out above. Taking records in does not by itself open them to the public: records
          under thirty years old stay closed unless agreed otherwise.
        </p>
        <div className="mt-12 grid grid-cols-2 gap-10 text-xs">
          <div>
            <div className="border-t border-ink pt-1">For the archives</div>
            <p className="mt-1 text-ink-soft">
              {a.decidedBy?.fullName}
              {a.decidedAt ? `, ${fmtDate(a.decidedAt)}` : ''}
            </p>
          </div>
          <div>
            <div className="border-t border-ink pt-1">For the depositor</div>
            <p className="mt-1 text-ink-soft">{a.contactPerson || a.depositingBody?.name || a.donorName}</p>
          </div>
        </div>
        <p className="mt-8 text-[10px] text-ink-soft">First issued {fmtDate(a.receiptIssuedAt)}</p>
      </article>
    </div>
  );
}
