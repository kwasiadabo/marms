/**
 * Public page for one item: its description, the scans for an open item (images page by page, PDFs in the viewer,
 * and the machine-read text), a suggested citation, and links to book a visit, ask for a copy or ask a question about
 * it.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  MessageCircleQuestion,
  Type,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../lib/api.js';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { useAuth } from '../../store/auth.js';
import { fmtDate } from '../../utils/format.js';
import { firstRequestDay } from '../searchroom/labels.js';
import { useInstitution } from '../../store/institution.js';
import { PdfViewer } from '../../components/viewer/PdfViewer.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  Input,
  MetaList,
  PageLoader,
} from '../../components/ui/index.js';
import { ITEM_TYPES, itemDates } from '../items/labels.js';

/**
 * Viewer for the scans of an open item: the current scan large, a strip of thumbnails, previous and next buttons,
 * and the scan's machine-read text on request.
 *
 * @param {object} props
 * @param {object[]} props.files The item's scans.
 * @returns {JSX.Element}
 */
function ScanViewer({ files }) {
  const [index, setIndex] = useState(0);
  const [showText, setShowText] = useState(false);
  const file = files[index];
  const text = useQuery({
    queryKey: ['public-text', file.id],
    queryFn: () => api.get(`/public/files/${file.id}/text`).then((r) => r.data.data.text),
    enabled: showText && file.hasText,
  });
  const viewUrl = apiUrl(`/api/v1/public/files/${file.id}/view`);
  return (
    <Card>
      <CardHeader
        title={file.label || `Scan ${index + 1} of ${files.length}`}
        actions={
          <div className="flex items-center gap-1">
            {file.hasText && (
              <Button
                size="sm"
                variant={showText ? 'primary' : 'secondary'}
                icon={Type}
                onClick={() => setShowText((v) => !v)}
              >
                Text
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={ExternalLink}
              onClick={() => window.open(viewUrl, '_blank', 'noopener')}
            >
              Full size
            </Button>
          </div>
        }
      />
      <CardBody>
        <div className="relative flex min-h-[320px] items-center justify-center rounded-lg bg-canvas">
          {file.mediaType === 'application/pdf' ? (
            <div className="w-full">
              <PdfViewer url={viewUrl} />
            </div>
          ) : (
            <img
              src={viewUrl}
              alt={file.label || `Scan ${index + 1}`}
              className="max-h-[75vh] max-w-full object-contain"
            />
          )}
          {files.length > 1 && (
            <>
              <Button
                size="icon"
                variant="secondary"
                className="absolute left-2 top-1/2 -translate-y-1/2"
                aria-label="Previous scan"
                disabled={index === 0}
                onClick={() => setIndex((i) => i - 1)}
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <Button
                size="icon"
                variant="secondary"
                className="absolute right-2 top-1/2 -translate-y-1/2"
                aria-label="Next scan"
                disabled={index === files.length - 1}
                onClick={() => setIndex((i) => i + 1)}
              >
                <ChevronRight className="h-5 w-5" />
              </Button>
            </>
          )}
        </div>
        {showText && (
          <div className="mt-4 max-h-80 overflow-y-auto whitespace-pre-line rounded-lg border border-line p-4 text-sm">
            <p className="mb-2 text-xs text-ink-soft">Machine-read text. It may contain mistakes.</p>
            {text.isLoading ? 'Loading…' : text.data || 'No text was found on this scan.'}
          </div>
        )}
        {files.length > 1 && (
          <ol className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Scans">
            {files.map((f, i) => (
              <li key={f.id}>
                <button
                  type="button"
                  aria-label={`Scan ${i + 1}`}
                  aria-current={i === index}
                  onClick={() => setIndex(i)}
                  className={`h-20 w-16 overflow-hidden rounded border-2 ${i === index ? 'border-brand-600' : 'border-line'}`}
                >
                  {f.hasThumbnail ? (
                    <img
                      src={apiUrl(`/api/v1/public/files/${f.id}/thumbnail`)}
                      alt=""
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="flex h-full items-center justify-center bg-canvas text-xs">{i + 1}</span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}

const ACCESS_TEXT = {
  open: 'Open',
  restricted: "Restricted: the Archivist's approval is needed",
  closed: 'Closed',
};

const IMAGE_REASONS = {
  sign_in: {
    title: 'Sign in to see the digitised images',
    body: "Digitised images are shown to registered searchers with a Searcher's Ticket or Visitor's Pass.",
  },
  ticket: {
    title: "A Searcher's Ticket or Visitor's Pass is needed",
    body: 'Apply from your account page, then collect and pay for a ticket or pass at the search room.',
  },
  restricted: {
    title: 'This record is restricted',
    body: 'Its images are shown once the Archivist has approved your request to see it. Ask for it below.',
  },
  closed: {
    title: 'This record is closed',
    body: 'It cannot be consulted until it opens.',
  },
};

/**
 * Explains why the digitised images of a record are not shown, and what to do.
 *
 * @param {object} props
 * @param {string|null} props.reason Why ("sign_in", "ticket", "restricted" or "closed").
 * @param {object} props.item The record.
 * @returns {JSX.Element}
 */
function ImagesNotice({ reason, item }) {
  const r = IMAGE_REASONS[reason] || {
    title: 'Digitised images are not shown online',
    body: 'You can ask for a copy or see the original in the search room.',
  };
  return (
    <Alert tone="info" title={r.title}>
      {r.body}
      {reason === 'closed' && item.closedUntil ? ` It opens on ${fmtDate(item.closedUntil)}.` : ''}{' '}
      {reason === 'sign_in' && (
        <Link className="font-semibold underline" to={`/login?next=/items/${item.id}`}>
          Sign in
        </Link>
      )}
      {reason === 'ticket' && (
        <Link className="font-semibold underline" to="/my">
          Your account
        </Link>
      )}
    </Alert>
  );
}

/**
 * For an approved searcher: asks for the record to be fetched for a day in the search room. Restricted records go
 * to the Archivist first; closed records cannot be asked for.
 *
 * @param {object} props
 * @param {object} props.item The record.
 * @returns {JSX.Element|null}
 */
function AskForRecord({ item }) {
  const user = useAuth((s) => s.user);
  const { lastRequestTime } = useInstitution();
  const me = useApi('my-searchroom', user ? '/searchroom/me' : null);
  const [day, setDay] = useState(() => firstRequestDay(lastRequestTime));
  const ask = useApiMutation(() => post('/searchroom/me/productions', { itemId: item.id, forDate: day }), {
    success: (r) =>
      r.data.status === 'awaiting_approval'
        ? 'Asked for: the Archivist will decide on this restricted record'
        : 'Asked for: collect it at the search-room desk',
    invalidate: ['my-searchroom'],
  });
  if (item.accessLevel === 'closed' || me.data?.data?.searcherProfile?.status !== 'approved') return null;
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <p className="text-sm font-semibold">Ask for it in the search room</p>
      <Input
        type="date"
        aria-label="Day"
        min={firstRequestDay(lastRequestTime)}
        value={day}
        onChange={(e) => setDay(e.target.value)}
      />
      <Button className="w-full" icon={BookOpen} loading={ask.isPending} onClick={() => ask.mutate()}>
        Ask for this record
      </Button>
      <p className="text-xs text-ink-soft">Records are fetched until {lastRequestTime} on the day.</p>
    </div>
  );
}

/**
 * Renders the item page.
 *
 * @returns {JSX.Element}
 */
export default function ItemPage() {
  const { id } = useParams();
  const { name } = useInstitution();
  const { data, isLoading, error, refetch } = useApi(['public-item', id], `/public/items/${id}`);
  const item = data?.data;
  useEffect(() => {
    if (item) document.title = `${item.title} · ${name}`;
  }, [item, name]);
  if (isLoading) return <PageLoader />;
  if (error)
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <ErrorState error={error} onRetry={refetch} title="This record is not available" />
      </div>
    );
  const citation = [
    item.creator,
    item.title,
    itemDates(item),
    `${name}, ${item.archivalReference || item.callNumber || item.referenceCode}`,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-ink-soft">
        <Link to="/search" className="hover:underline">
          Search
        </Link>{' '}
        / {ITEM_TYPES[item.itemType]}
      </nav>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <header>
            <p className="label-eyebrow">{ITEM_TYPES[item.itemType]}</p>
            <h1 className="mt-1 text-2xl font-extrabold leading-tight sm:text-3xl">{item.title}</h1>
            <p className="mt-2 text-ink-soft">{[item.creator, itemDates(item)].filter(Boolean).join(' · ')}</p>
          </header>
          {item.files.length > 0 && <ScanViewer files={item.files} />}
          {item.files.length === 0 && item.scanCount > 0 && <ImagesNotice reason={item.imagesReason} item={item} />}
          {item.description && (
            <Card>
              <CardHeader title="Description" />
              <CardBody className="prose-archive whitespace-pre-line text-[15px]">{item.description}</CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <MetaList
                items={[
                  { label: 'Reference', value: item.archivalReference || item.referenceCode },
                  { label: 'Access', value: ACCESS_TEXT[item.accessLevel] },
                  { label: 'Call number', value: item.callNumber },
                  { label: 'Creator', value: item.creator },
                  { label: 'Publisher', value: item.publisher },
                  { label: 'Place', value: item.placeOfPublication },
                  { label: 'Date', value: itemDates(item) },
                  { label: 'Language', value: item.language },
                  { label: 'Extent', value: item.extent },
                  { label: 'Identifier', value: item.identifier },
                  { label: 'Rights', value: item.rightsStatement, wide: true },
                ]}
              />
              {item.subjects?.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {item.subjects.map((s) => (
                    <Link key={s} to={`/search?q=${encodeURIComponent(s)}`}>
                      <Badge tone="brand">{s}</Badge>
                    </Link>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
        <aside className="space-y-4">
          <Card>
            <CardHeader title="Use this record" />
            <CardBody className="space-y-2">
              <AskForRecord item={item} />
              <Button
                className="w-full"
                variant="secondary"
                icon={CalendarDays}
                to={`/request?type=visit&item=${item.id}`}
              >
                Book a visit
              </Button>
              {item.canRequestCopy && (
                <Button className="w-full" variant="secondary" icon={Copy} to={`/request?type=copy&item=${item.id}`}>
                  Ask for a copy or scan
                </Button>
              )}
              <Button
                className="w-full"
                variant="ghost"
                icon={MessageCircleQuestion}
                to={`/request?type=enquiry&item=${item.id}`}
              >
                Ask about this record
              </Button>
              <p className="pt-1 text-xs text-ink-soft">
                Requests need an account. Consulting records needs a Searcher&apos;s Ticket or Visitor&apos;s Pass.
              </p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Cite this record" />
            <CardBody>
              <p className="text-sm">{citation}.</p>
            </CardBody>
          </Card>
        </aside>
      </div>
    </div>
  );
}
