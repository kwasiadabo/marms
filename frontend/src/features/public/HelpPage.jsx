/**
 * Public help page ("Visiting and copies"): becoming a searcher, the fees, visiting the search room, copies and
 * research, what can be seen online, and the user manual. Opening hours, search-room rules, fees and the copying
 * notice come from the archive's settings.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useInstitution } from '../../store/institution.js';
import { FileText } from 'lucide-react';
import { Card, CardBody } from '../../components/ui/index.js';

/** The user manual, served from /docs/marms-user-manual.pdf. */
const MANUAL_URL = `${import.meta.env.BASE_URL}docs/marms-user-manual.pdf`;

const CATEGORIES = [
  ['ghanaian', 'Ghanaian'],
  ['non_ghanaian', 'Non-Ghanaian'],
  ['ghanaian_student', 'Ghanaian student'],
  ['non_ghanaian_student', 'Non-Ghanaian student'],
];

/**
 * Formats an amount in Ghana cedis.
 *
 * @param {number|undefined} n
 * @returns {string}
 */
const cedis = (n) => (n === undefined || n === null ? '—' : `GH¢${Number(n).toLocaleString('en-GH')}`);

/**
 * The fees for tickets and passes, and for copies and certification, from the settings.
 *
 * @param {object} props
 * @param {object} props.fees The fees schedule.
 * @returns {JSX.Element}
 */
function Fees({ fees }) {
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
            <th className="py-1 font-semibold">Searcher</th>
            <th className="py-1 text-right font-semibold">Ticket (a year)</th>
            <th className="py-1 text-right font-semibold">Pass (a day)</th>
          </tr>
        </thead>
        <tbody>
          {CATEGORIES.map(([k, label]) => (
            <tr key={k} className="border-t border-line">
              <td className="py-1">{label}</td>
              <td className="py-1 text-right tabular-nums">{cedis(fees.searcherTicket?.[k])}</td>
              <td className="py-1 text-right tabular-nums">{cedis(fees.visitorPass?.[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
            <th className="py-1 font-semibold">Copies and certification</th>
            <th className="py-1 text-right font-semibold">Fee</th>
          </tr>
        </thead>
        <tbody>
          {[
            ['Copy, A4 (a page)', fees.copyA4],
            ['Copy, A3 (a page)', fees.copyA3],
            ['Comb binding, up to 20 pages', fees.bindingCombSmall],
            ['Comb binding, 21 to 50 pages', fees.bindingCombLarge],
            ['Full binding', fees.bindingFull],
            ['Authentication of a copy', fees.authentication],
          ].map(([label, n]) => (
            <tr key={label} className="border-t border-line">
              <td className="py-1">{label}</td>
              <td className="py-1 text-right tabular-nums">{cedis(n)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Renders the help page.
 *
 * @returns {JSX.Element}
 */
export default function HelpPage() {
  const inst = useInstitution();
  useEffect(() => {
    document.title = `Visiting and copies · ${inst.name}`;
  }, [inst.name]);
  const link = 'font-semibold text-brand-700 hover:underline';
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <p className="label-eyebrow">Help</p>
      <h1 className="mt-1 text-3xl font-extrabold">Visiting, copies and research</h1>
      <p className="mt-3 text-ink-soft">
        Searching the finding aids is open to everyone. To consult records, see digitised images online or make a
        request, create a free account and apply for a Searcher&apos;s Ticket; you can then follow your requests,
        download copies and see your receipts under{' '}
        <Link to="/my" className={link}>
          My account
        </Link>
        .
      </p>
      <div className="mt-8 space-y-4">
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">Becoming a searcher</h2>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink-soft">
              <li>
                <Link to="/register" className={link}>
                  Create an account
                </Link>{' '}
                and confirm your email address.
              </li>
              <li>
                On My account, choose <b>Apply</b> and give your nationality, whether you are a student, your identity
                document and what your research is about.
              </li>
              <li>
                The Archivist checks your identity document and approves your application. You can then be issued a{' '}
                <b>Searcher&apos;s Ticket</b> (valid for a year) or a <b>Temporary Visitor&apos;s Pass</b> (for one
                day).
              </li>
              <li>Pay the Cashier in cash or by MoMo. Your ticket or pass can be used as soon as it is paid for.</li>
            </ol>
            {inst.fees && <Fees fees={inst.fees} />}
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">Visiting the search room</h2>
            {inst.openingHours && <p className="mt-2 text-sm">Opening hours: {inst.openingHours}.</p>}
            {inst.address && <p className="mt-1 text-sm">Address: {inst.address}.</p>}
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-soft">
              <li>Sign the visitors&apos; book at the desk on arrival, with a ticket or pass valid that day.</li>
              <li>
                You may have no more than {inst.maxFilesOut} records at your seat at once, and no records are fetched
                after {inst.lastRequestTime}.
              </li>
              <li>
                Use pencils only. Records are handed to you at the desk and returned there; nothing leaves the search
                room.
              </li>
              <li>
                To have records ready when you arrive, choose <b>Book a visit</b> on a record&apos;s page: pick a day at
                least {inst.minNoticeDays} day{inst.minNoticeDays === 1 ? '' : 's'} ahead (up to {inst.maxItemsPerVisit}{' '}
                records). Staff confirm the date and time by email.
              </li>
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">Copies, certified copies and remote research</h2>
            <p className="mt-2 text-sm text-ink-soft">
              From a record&apos;s page choose <b>Ask for a copy or scan</b>, or{' '}
              <Link to="/request" className={link}>
                make a request
              </Link>{' '}
              for a certified copy, or for research by the archive&apos;s staff if you cannot visit. Copies are priced
              from the fees above when they are approved; research is quoted. Pay the Cashier in cash or by MoMo, and
              download the copy from your account when it is ready.
            </p>
            {inst.copiesNotice && <p className="mt-2 text-sm">{inst.copiesNotice}</p>}
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">What you can see online</h2>
            <dl className="mt-2 space-y-2 text-sm">
              <div>
                <dt className="font-semibold">Open</dt>
                <dd className="text-ink-soft">
                  The description is public. Where the record has been digitised, its images are shown to signed-in
                  searchers with a ticket or pass valid that day.
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Closed</dt>
                <dd className="text-ink-soft">
                  Under the thirty-year rule: the description is public, but the record is not produced or shown until
                  the date given.
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Restricted</dt>
                <dd className="text-ink-soft">
                  The description is public; each consultation needs the Archivist&apos;s approval.
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-sm text-ink-soft">
              Machine-read text from scans helps searching but may contain mistakes; the image itself is the
              authoritative copy.
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">User manual</h2>
            <p className="mt-2 text-sm text-ink-soft">
              The full guide to MARMS: searching, becoming a searcher, requests, and how the archive&apos;s staff
              receive, describe, produce and safeguard records.
            </p>
            <a
              href={MANUAL_URL}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline"
            >
              <FileText className="h-4 w-4" aria-hidden />
              Read the user manual (PDF, 1 MB)
            </a>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">Questions</h2>
            <p className="mt-2 text-sm text-ink-soft">
              If you cannot find what you are looking for,{' '}
              <Link to="/request?type=enquiry" className={link}>
                send an enquiry
              </Link>
              {inst.contactEmail ? (
                <>
                  {' '}
                  or email{' '}
                  <a className={link} href={`mailto:${inst.contactEmail}`}>
                    {inst.contactEmail}
                  </a>
                </>
              ) : null}
              .
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
