/**
 * Public help page: how to visit the reading room, ask for copies and ask questions, and what the access levels on
 * item pages mean. Opening hours, notice and copying conditions come from the library's settings.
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
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <p className="label-eyebrow">Help</p>
      <h1 className="mt-1 text-3xl font-extrabold">Visiting, copies and questions</h1>
      <p className="mt-3 text-ink-soft">
        Searching the finding aids is open to everyone. To book a visit, ask for a copy or send a question, create a
        free account; you can then follow your requests and download copies from{' '}
        <Link to="/my" className="font-semibold text-brand-700 hover:underline">
          My requests
        </Link>
        .
      </p>
      <div className="mt-8 space-y-4">
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">Visiting the search room</h2>
            {inst.openingHours && <p className="mt-2 text-sm">Opening hours: {inst.openingHours}.</p>}
            {inst.address && <p className="mt-1 text-sm">Address: {inst.address}.</p>}
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink-soft">
              <li>Find the records you want to see and choose “See it in the search room”.</li>
              <li>
                Pick a day at least {inst.minNoticeDays} day{inst.minNoticeDays === 1 ? '' : 's'} ahead (up to{' '}
                {inst.maxItemsPerVisit} items per visit) and say briefly what your research is about.
              </li>
              <li>Staff confirm the date and time by email, or explain why the visit is not possible.</li>
              <li>On the day, bring an identity document. Records are handed to you at the desk and returned there.</li>
            </ol>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">Copies and scans</h2>
            <p className="mt-2 text-sm text-ink-soft">
              From an item&apos;s page choose “Ask for a copy or scan” and say which pages or parts you need. When the
              copy is ready you will be emailed, and you can download it from your account.
            </p>
            {inst.copiesNotice && <p className="mt-2 text-sm">{inst.copiesNotice}</p>}
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">What you can see online</h2>
            <dl className="mt-2 space-y-2 text-sm">
              <div>
                <dt className="font-semibold">Readable online</dt>
                <dd className="text-ink-soft">The description and the scans are on the item&apos;s page.</dd>
              </div>
              <div>
                <dt className="font-semibold">Description only</dt>
                <dd className="text-ink-soft">
                  The description is online. To read the record, visit the search room or ask for a copy.
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-sm text-ink-soft">
              Machine-read text from scans helps searching but may contain mistakes; the scan itself is the
              authoritative copy.
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">User manual</h2>
            <p className="mt-2 text-sm text-ink-soft">
              The full guide to the archives system: searching, requests, and how archive staff describe, digitise and
              publish records.
            </p>
            <a
              href={MANUAL_URL}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline"
            >
              <FileText className="h-4 w-4" aria-hidden />
              Read the user manual (PDF, 470 KB)
            </a>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <h2 className="text-lg font-bold">Questions</h2>
            <p className="mt-2 text-sm text-ink-soft">
              If you cannot find what you are looking for,{' '}
              <Link to="/request?type=enquiry" className="font-semibold text-brand-700 hover:underline">
                send an enquiry
              </Link>
              {inst.contactEmail ? (
                <>
                  {' '}
                  or email{' '}
                  <a className="font-semibold text-brand-700 hover:underline" href={`mailto:${inst.contactEmail}`}>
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
