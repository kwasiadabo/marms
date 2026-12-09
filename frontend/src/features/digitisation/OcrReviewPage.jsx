/**
 * Page-by-page OCR review of one scan (ported from UG-ARMS).
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, CheckCheck, Save, History, RefreshCw } from 'lucide-react';
import { apiUrl } from '../../lib/api.js';
import { useApi, useApiMutation, post, put } from '../../lib/query.js';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { PdfViewer } from '../../components/viewer/PdfViewer.jsx';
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
  PageLoader,
  StatusBadge,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDateTime } from '../../utils/format.js';

const REVIEW_LABEL = { pending: 'Not reviewed', corrected: 'Corrected, not approved', approved: 'Approved' };

/**
 * Shows a scan next to the text read from each page, with the page's confidence. The reviewer corrects the text and
 * saves it as a new revision, optionally approving it for search; approves every page at once; reads earlier
 * revisions; or runs OCR again. OCR text is not an authoritative transcription.
 *
 * @returns {JSX.Element}
 */
export default function OcrReviewPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useApi(['ocr-file', id], `/ocr/files/${id}`, null, {
    refetchInterval: (q) => (['pending', 'running'].includes(q.state.data?.data.file.ocrStatus) ? 4000 : false),
  });
  const [idx, setIdx] = useState(0);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [revOpen, setRevOpen] = useState(false);
  const pages = data?.data.pages || [];
  const page = pages[Math.min(idx, Math.max(pages.length - 1, 0))];
  useEffect(() => {
    setText(page?.text || '');
    setNote('');
  }, [page?.id, page?.currentRevision]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = Boolean(page) && text !== (page.text || '');
  useUnsavedChanges(dirty);
  const inval = [['ocr-file', id], 'ocr-queue'];
  const save = useApiMutation(
    ({ approve }) => put(`/ocr/pages/${page.id}`, { text, approve, note: note || undefined }),
    {
      success: (_, v) => (v.approve ? 'Saved and approved for search' : 'Correction saved as a new revision'),
      invalidate: inval,
      onSuccess: (_, v) => {
        if (v.approve && idx < pages.length - 1) setIdx(idx + 1);
      },
    },
  );
  const approve = useApiMutation((pageIds) => post(`/ocr/files/${id}/approve`, { pageIds }), {
    success: (r) => `${r.data.approved} page${r.data.approved === 1 ? '' : 's'} approved for search`,
    invalidate: inval,
  });
  const rerun = useApiMutation(() => post(`/ocr/files/${id}/rerun`, {}), {
    success: 'OCR is reading the scan again',
    invalidate: inval,
  });
  const revisions = useApi(['ocr-revisions', page?.id], page ? `/ocr/pages/${page.id}/revisions` : null, null, {
    enabled: revOpen && Boolean(page),
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const { file, summary, runs } = data.data;
  const item = file.item;
  const running = ['pending', 'running'].includes(file.ocrStatus);
  const viewUrl = apiUrl(`/api/v1/items/${item.id}/files/${file.id}/view`);
  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: 'OCR review', to: '/staff/ocr' },
          { label: item.referenceCode, to: `/staff/items/${item.id}` },
          { label: file.label || file.originalFilename },
        ]}
        eyebrow={
          <Link to={`/staff/items/${item.id}`} className="hover:underline">
            {item.referenceCode} · {item.title}
          </Link>
        }
        title={file.label || file.originalFilename}
        documentTitle={`OCR: ${item.referenceCode}`}
        meta={
          <>
            {file.ocrEngine && <Badge tone="blue">{file.ocrEngine}</Badge>}
            <span className="text-sm text-ink-soft">
              {summary.approved} of {summary.pages} pages approved
              {summary.meanConfidence !== null && ` · mean confidence ${Math.round(summary.meanConfidence)}%`}
              {runs.length > 1 && ` · reading ${file.ocrRun} of ${runs.length}`}
            </span>
          </>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              icon={RefreshCw}
              loading={rerun.isPending}
              disabled={running || file.status !== 'ready'}
              onClick={() => rerun.mutate()}
            >
              Run OCR again
            </Button>
            {pages.length > 0 && summary.approved < summary.pages && (
              <Button size="sm" icon={CheckCheck} loading={approve.isPending} onClick={() => approve.mutate(undefined)}>
                Approve all pages
              </Button>
            )}
          </>
        }
      />
      {running && <Alert className="mb-4">OCR is reading this scan. The page updates when it finishes.</Alert>}
      {file.ocrStatus === 'failed' && (
        <Alert tone="danger" className="mb-4" title="The last OCR reading failed">
          {file.processingError} The scan itself is unaffected.
        </Alert>
      )}
      {!pages.length ? (
        <EmptyState title="No OCR text yet" description="Run OCR to read the scan's text." />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={ChevronLeft}
              disabled={idx === 0}
              onClick={() => setIdx(idx - 1)}
              aria-label="Previous page"
            />
            <span className="text-sm tabular-nums">
              Page {page.pageNumber} of {pages.length}
            </span>
            <Button
              size="sm"
              variant="secondary"
              icon={ChevronRight}
              disabled={idx >= pages.length - 1}
              onClick={() => setIdx(idx + 1)}
              aria-label="Next page"
            />
            {page.confidence !== null && (
              <Badge tone={page.needsReview ? 'amber' : 'green'}>
                Confidence {Math.round(Number(page.confidence))}%{page.needsReview ? ' · check carefully' : ''}
              </Badge>
            )}
            <StatusBadge status={page.reviewStatus} label={REVIEW_LABEL[page.reviewStatus]} />
            {page.approvedForSearch && <Badge tone="green">Searchable</Badge>}
            <ol className="ml-auto flex flex-wrap gap-1" aria-label="Pages">
              {pages.map((pg, n) => (
                <li key={pg.id}>
                  <button
                    type="button"
                    onClick={() => setIdx(n)}
                    aria-current={n === idx ? 'page' : undefined}
                    aria-label={`Page ${pg.pageNumber}, ${REVIEW_LABEL[pg.reviewStatus]}`}
                    className={`h-6 min-w-6 rounded px-1 text-xs tabular-nums ring-1 ${
                      n === idx ? 'ring-2 ring-brand-600' : 'ring-line'
                    } ${pg.approvedForSearch ? 'bg-emerald-50 text-emerald-800' : pg.needsReview ? 'bg-amber-50 text-amber-800' : 'bg-white'}`}
                  >
                    {pg.pageNumber}
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Scan" />
              <CardBody>
                {file.mediaType === 'application/pdf' ? (
                  <PdfViewer url={viewUrl} />
                ) : (
                  <a href={viewUrl} target="_blank" rel="noreferrer">
                    <img
                      src={viewUrl}
                      alt={`Scan ${file.label || file.originalFilename}`}
                      className="max-h-[75vh] w-full rounded-lg border border-line object-contain"
                    />
                  </a>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title="Text read from the page"
                description={`Revision ${page.currentRevision}${page.reviewedBy ? ` · last reviewed by ${page.reviewedBy.fullName}, ${fmtDateTime(page.reviewedAt)}` : ''}`}
                actions={
                  <Button size="sm" variant="ghost" icon={History} onClick={() => setRevOpen(true)}>
                    Revisions
                  </Button>
                }
              />
              <CardBody className="space-y-3">
                <Textarea
                  aria-label={`Text of page ${page.pageNumber}`}
                  rows={22}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  className="font-mono text-[13px]"
                />
                <Field label="Note on this correction">
                  <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="secondary"
                    icon={Save}
                    disabled={!dirty}
                    loading={save.isPending}
                    onClick={() => save.mutate({ approve: false })}
                  >
                    Save correction
                  </Button>
                  {dirty || !page.approvedForSearch ? (
                    <Button
                      icon={CheckCheck}
                      loading={save.isPending || approve.isPending}
                      onClick={() => (dirty ? save.mutate({ approve: true }) : approve.mutate([page.id]))}
                    >
                      {dirty ? 'Save and approve' : 'Approve this page'}
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-ink-soft">
                  OCR text helps searching but is not an authoritative transcription. Every revision is kept.
                </p>
              </CardBody>
            </Card>
          </div>
        </>
      )}
      <Dialog
        open={revOpen}
        onClose={() => setRevOpen(false)}
        size="lg"
        title={`Revisions of page ${page?.pageNumber}`}
      >
        <ul className="space-y-3">
          {revisions.data?.data.map((r) => (
            <li key={r.id} className="rounded-lg border border-line p-3 text-sm">
              <p className="text-xs font-semibold text-ink-soft">
                Revision {r.revision} · {r.source === 'engine' ? 'OCR engine' : r.editedBy?.fullName} ·{' '}
                {fmtDateTime(r.createdAt)}
              </p>
              {r.note && <p className="mt-1 text-xs">{r.note}</p>}
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs">{r.text}</pre>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}
