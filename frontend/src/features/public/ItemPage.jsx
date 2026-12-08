/**
 * Public page for one item: its description, the scans for an open item (images page by page, PDFs in the viewer,
 * and the machine-read text), a suggested citation, and links to book a visit, ask for a copy or ask a question about
 * it.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, ExternalLink, MessageCircleQuestion, Type } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../lib/api.js';
import { useApi } from '../../lib/query.js';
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
  const citation = [item.creator, item.title, itemDates(item), `${name}, ${item.callNumber || item.referenceCode}`]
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
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <header>
            <p className="label-eyebrow">{ITEM_TYPES[item.itemType]}</p>
            <h1 className="mt-1 text-2xl font-extrabold leading-tight sm:text-3xl">{item.title}</h1>
            <p className="mt-2 text-ink-soft">{[item.creator, itemDates(item)].filter(Boolean).join(' · ')}</p>
          </header>
          {item.files.length > 0 && <ScanViewer files={item.files} />}
          {item.files.length === 0 && item.scanCount > 0 && (
            <Alert tone="info" title="Scans available on request">
              This record has been scanned but the scans are not shown online. You can ask for a copy or see the
              original in the search room.
            </Alert>
          )}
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
                  { label: 'Reference', value: item.referenceCode },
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
              <Button className="w-full" icon={CalendarDays} to={`/request?type=visit&item=${item.id}`}>
                See it in the search room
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
              <p className="pt-1 text-xs text-ink-soft">Requests need a free account.</p>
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
