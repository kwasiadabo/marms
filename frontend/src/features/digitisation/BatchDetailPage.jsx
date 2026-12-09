/**
 * A digitisation batch: its items, capture, quality review, settings and history (ported from UG-ARMS).
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Plus, Archive, Upload, CheckCircle2, XCircle, RotateCcw, SkipForward, Trash2, ScanText } from 'lucide-react';
import { api, apiUrl } from '../../lib/api.js';
import { useApi, useApiMutation, post, del, patch } from '../../lib/query.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Timeline } from '../../components/feedback/Timeline.jsx';
import { UploadProgress } from '../../components/forms/UploadProgress.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  Checkbox,
  ConfirmDialog,
  Dialog,
  ErrorState,
  Field,
  Input,
  MetaList,
  PageLoader,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDateTime, humanize } from '../../utils/format.js';
import {
  BATCH_ACTIONS,
  BATCH_ACTION_HELP,
  BATCH_STATUSES,
  QA_CHECKS,
  DigStatus,
  ItemPicker,
  OperatorSelect,
  Progress,
} from './shared.jsx';

const OUTCOMES = { pass: 'Pass', rework: 'Needs rework', fail: 'Fail' };
const QA_TONE = { passed: 'green', failed: 'red' };

/**
 * One item in a batch: its pages, its scans with their processing, OCR and review state, and the actions open at
 * the batch's stage. The operator uploads scans and records the item as captured or skipped; reviewers open the
 * quality review.
 *
 * @param {object} props
 * @param {object} props.entry The batch entry, with its item and scans.
 * @param {object} props.batch The batch.
 * @param {boolean} props.canCapture Whether the user may capture.
 * @param {boolean} props.canQa Whether the user may review this batch.
 * @param {boolean} props.canOcr Whether the user may review OCR text.
 * @param {(entry: object) => void} props.onReview Opens the quality review.
 * @returns {JSX.Element}
 */
function EntryRow({ entry, batch, canCapture, canQa, canOcr, onReview }) {
  const [progress, setProgress] = useState(null);
  const inval = [['dig-batch', batch.id]];
  const item = entry.item;
  const files = item?.files || [];
  const upload = useApiMutation(
    (list) => {
      const fd = new FormData();
      [...list].forEach((f) => fd.append('files', f));
      setProgress(0);
      return api
        .post(`/items/${item.id}/files`, fd, {
          timeout: 0,
          onUploadProgress: (e) => setProgress(Math.round((e.loaded / (e.total || 1)) * 100)),
        })
        .then((r) => r.data)
        .finally(() => setProgress(null));
    },
    {
      success: (r) => `${r.data.length} scan${r.data.length === 1 ? '' : 's'} uploaded; processing has started`,
      invalidate: inval,
    },
  );
  const captured = useApiMutation((b) => post(`/digitisation/entries/${entry.id}/captured`, b), {
    success: (r) => (r.data.status === 'skipped' ? 'Record skipped' : 'Recorded as captured'),
    invalidate: inval,
  });
  const remove = useApiMutation(() => del(`/digitisation/entries/${entry.id}`), {
    success: 'Taken out of the batch',
    invalidate: inval,
  });
  const capturing = ['in_progress', 'rework_required'].includes(batch.status);
  const pages = files.reduce((n, f) => n + (f.pageCount || 1), 0);
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">
            {entry.sequence}.{' '}
            <Link className="hover:underline" to={`/staff/items/${item.id}`}>
              <span className="font-mono text-xs text-accent-700">{item.referenceCode}</span> {item.title}
            </Link>
          </p>
          <p className="text-xs text-ink-soft">
            {entry.capturedPages ?? 0} of {entry.expectedPages ?? '?'} pages captured · item stage{' '}
            {humanize(item.status)}
            {entry.notes && ` · ${entry.notes}`}
          </p>
        </div>
        <span className="flex items-center gap-2">
          <DigStatus status={entry.status} />
          {batch.status === 'planned' && canCapture && (
            <Button
              size="sm"
              variant="ghost"
              icon={Trash2}
              aria-label={`Take ${item.referenceCode} out of the batch`}
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            />
          )}
        </span>
      </div>
      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {files.map((f) => (
            <li
              key={f.id}
              className="inline-flex items-center gap-1.5 rounded-md border border-line py-1 pl-1 pr-2 text-xs"
            >
              {f.hasThumbnail ? (
                <img
                  src={apiUrl(`/api/v1/items/${item.id}/files/${f.id}/thumbnail`)}
                  alt=""
                  className="h-8 w-6 rounded object-cover"
                />
              ) : (
                <span className="h-8 w-6 rounded bg-canvas" aria-hidden />
              )}
              <span className="max-w-[10rem] truncate">{f.label || f.originalFilename}</span>
              <StatusBadge status={f.status} />
              {f.qaStatus !== 'not_reviewed' && <Badge tone={QA_TONE[f.qaStatus]}>QA {f.qaStatus}</Badge>}
              {f.ocrStatus === 'succeeded' && canOcr ? (
                <Link
                  to={`/staff/ocr/${f.id}`}
                  className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                >
                  <ScanText className="h-3.5 w-3.5" aria-hidden /> OCR
                </Link>
              ) : (
                f.ocrStatus !== 'not_applicable' && <Badge tone="blue">OCR {humanize(f.ocrStatus)}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canCapture && capturing && ['pending', 'rework', 'captured', 'skipped'].includes(entry.status) && (
          <>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-line px-3 text-[13px] hover:border-brand-300 focus-within:ring-2 focus-within:ring-brand-600/25">
              <Upload className="h-4 w-4" aria-hidden />
              Upload scans
              <input
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.tif,.tiff,.webp,.pdf"
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files.length) upload.mutate([...e.target.files]);
                  e.target.value = '';
                }}
              />
            </label>
            {entry.status !== 'captured' && (
              <Button
                size="sm"
                variant="secondary"
                loading={captured.isPending}
                onClick={() => captured.mutate({ capturedPages: pages })}
              >
                Mark captured
              </Button>
            )}
            {entry.status !== 'skipped' && (
              <Button
                size="sm"
                variant="ghost"
                icon={SkipForward}
                onClick={() => captured.mutate({ skip: true, notes: 'Skipped at capture' })}
              >
                Skip
              </Button>
            )}
          </>
        )}
        {progress !== null && (
          <div className="basis-full">
            <UploadProgress percent={progress} />
          </div>
        )}
        {canQa && batch.status === 'quality_review' && entry.status !== 'skipped' && (
          <Button size="sm" variant="secondary" onClick={() => onReview(entry)}>
            Review quality
          </Button>
        )}
      </div>
    </li>
  );
}

/**
 * Shows a batch with its progress, items, reviews, capture settings and history, and the actions open to the user:
 * start capture, send for processing, send for quality review, ask for rework (with a note), pass, complete or fail.
 * The operator cannot review their own batch. Reviewers record a pass, rework or fail per item, with comments for
 * anything but a pass.
 *
 * @returns {JSX.Element}
 */
export default function BatchDetailPage() {
  const { id } = useParams();
  const { can, canAny, user } = useCan();
  const [tab, setTab] = useState('items');
  const [action, setAction] = useState(null);
  const [adding, setAdding] = useState(null);
  const [fromAccession, setFromAccession] = useState(false);
  const [review, setReview] = useState(null);
  const [editing, setEditing] = useState(null);
  const { data, isLoading, error, refetch } = useApi(['dig-batch', id], `/digitisation/batches/${id}`, null, {
    refetchInterval: (q) => {
      const pr = q.state.data?.data.progress;
      return pr && (pr.filesProcessing || pr.ocrPending) ? 5000 : false;
    },
  });
  const inval = [['dig-batch', id], 'digitisation-batches'];
  const act = useApiMutation((b) => post(`/digitisation/batches/${id}/transition`, b), {
    success: 'Batch updated',
    invalidate: [...inval, 'items'],
    onSuccess: () => setAction(null),
  });
  const addItems = useApiMutation((items) => post(`/digitisation/batches/${id}/items`, { items }), {
    success: (r) => `${r.data.length} record${r.data.length === 1 ? '' : 's'} added`,
    invalidate: inval,
    onSuccess: () => setAdding(null),
  });
  const doReview = useApiMutation((b) => post(`/digitisation/entries/${review.id}/review`, b), {
    success: 'Review recorded',
    invalidate: inval,
    onSuccess: () => setReview(null),
  });
  const save = useApiMutation((b) => patch(`/digitisation/batches/${id}`, b), {
    success: 'Batch updated',
    invalidate: inval,
    onSuccess: () => setEditing(null),
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const b = data.data;
  const pr = b.progress;
  const canCapture = canAny('digitisation.capture', 'digitisation.manage');
  const isOperator = b.operatorId === user?.id;
  const canQa = canAny('digitisation.qa', 'digitisation.manage') && !isOperator;
  const canOcr = can('ocr.review');
  const history = b.history.map((h) => ({
    id: h.seq,
    action: humanize(h.action.replace(/^digitisation\./, '').replace(/^batch_/, '')),
    toState: h.after?.status,
    actor: h.actor,
    createdAt: h.occurredAt,
    reason: h.reason,
  }));
  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: 'Digitisation', to: '/staff/digitisation' },
          { label: b.project.code, to: `/staff/digitisation/projects/${b.project.id}` },
          { label: b.batchNumber },
        ]}
        eyebrow={`${b.batchNumber} · ${b.project.code}`}
        title={b.project.title}
        documentTitle={b.batchNumber}
        meta={
          <>
            <DigStatus status={b.status} />
            <Progress value={pr.percentComplete} />
            <span className="text-sm text-ink-soft">Operator: {b.operator?.fullName || 'not assigned'}</span>
          </>
        }
        actions={
          <>
            {b.availableActions.map((a) => (
              <Button
                key={a}
                size="sm"
                variant={BATCH_ACTIONS[a].tone === 'danger' ? 'ghost' : BATCH_ACTIONS[a].tone}
                onClick={() => setAction(a)}
              >
                {BATCH_ACTIONS[a].label}
              </Button>
            ))}
            {['planned', 'in_progress', 'rework_required'].includes(b.status) && canCapture && (
              <Button size="sm" variant="secondary" icon={Plus} onClick={() => setAdding([])}>
                Add records
              </Button>
            )}
            {['planned', 'in_progress', 'rework_required'].includes(b.status) && canCapture && (
              <Button size="sm" variant="secondary" icon={Archive} onClick={() => setFromAccession(true)}>
                Add from an accession
              </Button>
            )}
          </>
        }
      />
      {pr.filesProcessing > 0 && (
        <Alert className="mb-4">
          {pr.filesProcessing} scan{pr.filesProcessing === 1 ? ' is' : 's are'} being checked for malware, given viewing
          copies and read by OCR. This page refreshes by itself.
        </Alert>
      )}
      {pr.filesFailed > 0 && (
        <Alert tone="warning" className="mb-4">
          {pr.filesFailed} scan{pr.filesFailed === 1 ? '' : 's'} failed processing. Re-process or remove{' '}
          {pr.filesFailed === 1 ? 'it' : 'them'} from the item’s page before quality review.
        </Alert>
      )}
      {b.status === 'quality_review' && isOperator && canAny('digitisation.qa') && (
        <Alert className="mb-4">You captured this batch, so someone else must review its quality.</Alert>
      )}
      {b.status === 'rework_required' && (
        <Alert tone="warning" className="mb-4" title="Rework needed">
          {b.history.find((h) => h.action === 'digitisation.batch_request_rework')?.reason}
        </Alert>
      )}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ['Captured', `${pr.captured} of ${pr.items}`],
          ['Passed review', pr.qaPassed],
          ['Failed or rework', pr.qaFailed],
          ['Pages', `${pr.capturedPages} of ${pr.expectedPages || '?'}`],
        ].map(([l, v]) => (
          <Card key={l} className="p-4">
            <p className="text-xs font-semibold text-ink-soft">{l}</p>
            <p className="mt-1 text-xl font-extrabold tabular-nums">{v}</p>
          </Card>
        ))}
      </div>
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'items', label: 'Records', count: b.items.length },
          { value: 'reviews', label: 'Quality reviews', count: b.reviews.length },
          { value: 'spec', label: 'Capture settings' },
          { value: 'history', label: 'History' },
        ]}
      />
      {tab === 'items' && (
        <Card>
          <ul className="divide-y divide-line">
            {b.items.map((e) => (
              <EntryRow
                key={e.id}
                entry={e}
                batch={b}
                canCapture={canCapture}
                canQa={canQa}
                canOcr={canOcr}
                onReview={(x) =>
                  setReview({
                    ...x,
                    outcome: 'pass',
                    fileId: '',
                    comments: '',
                    checks: Object.fromEntries(Object.keys(QA_CHECKS).map((c) => [c, true])),
                  })
                }
              />
            ))}
          </ul>
          {!b.items.length && (
            <CardBody className="text-sm text-ink-soft">
              Add the archive records to capture. Records that have not yet gone for approval can be added.
            </CardBody>
          )}
        </Card>
      )}
      {tab === 'reviews' && (
        <Card>
          <ul className="divide-y divide-line">
            {b.reviews.map((r) => {
              const entry = b.items.find((i) => i.id === r.digitisationItemId);
              const file = entry?.item.files.find((f) => f.id === r.fileId);
              const failed = Object.entries(r.checks || {}).filter(([, v]) => v === false);
              return (
                <li key={r.id} className="px-5 py-3 text-sm">
                  <p className="font-semibold">
                    {r.outcome === 'pass' ? (
                      <CheckCircle2 className="mr-1 inline h-4 w-4 text-emerald-600" aria-hidden />
                    ) : r.outcome === 'fail' ? (
                      <XCircle className="mr-1 inline h-4 w-4 text-red-600" aria-hidden />
                    ) : (
                      <RotateCcw className="mr-1 inline h-4 w-4 text-amber-600" aria-hidden />
                    )}
                    {OUTCOMES[r.outcome]}: {entry ? `${entry.item.referenceCode} ${entry.item.title}` : 'item'}
                    {file && ` (${file.label || file.originalFilename})`}
                  </p>
                  <p className="text-ink-soft">
                    {r.reviewer?.fullName}, {fmtDateTime(r.createdAt)}
                  </p>
                  {r.comments && <p className="mt-1 whitespace-pre-line">{r.comments}</p>}
                  {failed.length > 0 && (
                    <p className="text-xs text-red-700">Not met: {failed.map(([k]) => QA_CHECKS[k] || k).join(', ')}</p>
                  )}
                </li>
              );
            })}
          </ul>
          {!b.reviews.length && <CardBody className="text-sm text-ink-soft">No reviews yet.</CardBody>}
        </Card>
      )}
      {tab === 'spec' && (
        <Card>
          <CardBody>
            {can('digitisation.manage') && ['planned', 'in_progress', 'rework_required'].includes(b.status) && (
              <div className="mb-4 flex justify-end">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setEditing({
                      operatorId: b.operatorId || '',
                      captureDevice: b.captureDevice || '',
                      resolutionDpi: b.resolutionDpi || '',
                      colourProfile: b.colourProfile || '',
                      bitDepth: b.bitDepth || '',
                      fileNamingPattern: b.fileNamingPattern || '',
                      ocrEnabled: b.ocrEnabled,
                      ocrLanguage: b.ocrLanguage || 'eng',
                      notes: b.notes || '',
                    })
                  }
                >
                  Change settings
                </Button>
              </div>
            )}
            <MetaList
              items={[
                { label: 'Status', value: BATCH_STATUSES[b.status] },
                { label: 'Operator', value: b.operator?.fullName },
                { label: 'Passed by', value: b.qaReviewer?.fullName },
                { label: 'Scanner or camera', value: b.captureDevice },
                { label: 'Resolution', value: b.resolutionDpi && `${b.resolutionDpi} dpi` },
                { label: 'Colour profile', value: b.colourProfile },
                { label: 'Bit depth', value: b.bitDepth && `${b.bitDepth}-bit` },
                { label: 'File naming', value: b.fileNamingPattern },
                { label: 'OCR', value: b.ocrEnabled ? `On (${b.ocrLanguage})` : 'Off' },
                {
                  label: 'Capture standard',
                  value:
                    b.project.qualityProfile &&
                    `${b.project.qualityProfile.name}: at least ${b.project.qualityProfile.minResolutionDpi} dpi`,
                },
                { label: 'Capture started', value: b.captureStartedAt && fmtDateTime(b.captureStartedAt) },
                { label: 'Finished', value: b.completedAt && fmtDateTime(b.completedAt) },
                { label: 'Notes', value: b.notes, wide: true },
              ]}
            />
          </CardBody>
        </Card>
      )}
      {tab === 'history' && (
        <Card>
          <CardBody>
            <Timeline items={history} />
          </CardBody>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(action)}
        onClose={() => setAction(null)}
        title={`${BATCH_ACTIONS[action]?.label}?`}
        description={BATCH_ACTION_HELP[action]}
        loading={act.isPending}
        confirmLabel={BATCH_ACTIONS[action]?.label}
        tone={action === 'fail' ? 'danger' : 'primary'}
        requireReason={BATCH_ACTIONS[action]?.note ? true : 'optional'}
        onConfirm={({ reason }) => act.mutate({ action, reason })}
      />
      <Dialog
        open={Boolean(adding)}
        onClose={() => setAdding(null)}
        size="lg"
        title="Add records to the batch"
        description="Find each record by its reference code or title. Records already sent for approval, or in another open batch, cannot be added."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdding(null)}>
              Cancel
            </Button>
            <Button
              disabled={!adding?.length}
              loading={addItems.isPending}
              onClick={() =>
                addItems.mutate(
                  adding.map((a) => ({
                    itemId: a.id,
                    expectedPages: a.expectedPages ? Number(a.expectedPages) : null,
                  })),
                )
              }
            >
              Add {adding?.length || ''} item{adding?.length === 1 ? '' : 's'}
            </Button>
          </>
        }
      >
        {adding && (
          <div className="space-y-4">
            <ItemPicker
              exclude={[...b.items.map((e) => e.itemId), ...adding.map((a) => a.id)]}
              onPick={(i) => setAdding([...adding, { ...i, expectedPages: '' }])}
            />
            {adding.length > 0 && (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {adding.map((a, n) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-mono text-xs text-accent-700">{a.referenceCode}</span> {a.title}
                    </span>
                    <Input
                      type="number"
                      min={0}
                      className="h-8 w-28"
                      aria-label={`Expected pages for ${a.referenceCode}`}
                      placeholder="Pages"
                      value={a.expectedPages}
                      onChange={(e) =>
                        setAdding(adding.map((x, k) => (k === n ? { ...x, expectedPages: e.target.value } : x)))
                      }
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      aria-label={`Remove ${a.referenceCode}`}
                      onClick={() => setAdding(adding.filter((_, k) => k !== n))}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Dialog>
      <Dialog
        open={Boolean(review)}
        onClose={() => setReview(null)}
        title={`Quality review: ${review?.item.referenceCode}`}
        description={review?.item.title}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReview(null)}>
              Cancel
            </Button>
            <Button
              loading={doReview.isPending}
              variant={review?.outcome === 'pass' ? 'primary' : 'danger'}
              disabled={review?.outcome !== 'pass' && !review?.comments.trim()}
              onClick={() =>
                doReview.mutate({
                  outcome: review.outcome,
                  checks: review.checks,
                  comments: review.comments || undefined,
                  fileId: review.fileId || undefined,
                })
              }
            >
              Record: {OUTCOMES[review?.outcome]}
            </Button>
          </>
        }
      >
        {review && (
          <div className="space-y-4">
            <fieldset>
              <legend className="mb-2 text-[13px] font-semibold">Checks</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {Object.entries(QA_CHECKS).map(([c, label]) => (
                  <Checkbox
                    key={c}
                    label={label}
                    checked={review.checks[c]}
                    onChange={(e) => {
                      const checks = { ...review.checks, [c]: e.target.checked };
                      const allMet = Object.values(checks).every(Boolean);
                      setReview({
                        ...review,
                        checks,
                        outcome: !allMet && review.outcome === 'pass' ? 'rework' : review.outcome,
                      });
                    }}
                  />
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Outcome">
                <select
                  className="h-10 w-full rounded-lg border border-line bg-white px-2 text-sm"
                  value={review.outcome}
                  onChange={(e) => setReview({ ...review, outcome: e.target.value })}
                >
                  {Object.entries(OUTCOMES).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Applies to">
                <select
                  className="h-10 w-full rounded-lg border border-line bg-white px-2 text-sm"
                  value={review.fileId}
                  onChange={(e) => setReview({ ...review, fileId: e.target.value })}
                >
                  <option value="">All of the record’s scans</option>
                  {review.item.files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label || f.originalFilename}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Comments" required={review.outcome !== 'pass'}>
              <Textarea
                rows={3}
                value={review.comments}
                onChange={(e) => setReview({ ...review, comments: e.target.value })}
              />
            </Field>
            <p className="text-xs text-ink-soft">
              A failed scan cannot be published. Failed captures are never overwritten: during rework, upload new scans
              and remove the rejected ones from the record’s page.
            </p>
          </div>
        )}
      </Dialog>
      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        size="lg"
        title="Capture settings"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              loading={save.isPending}
              onClick={() =>
                save.mutate({
                  operatorId: editing.operatorId || null,
                  captureDevice: editing.captureDevice || null,
                  resolutionDpi: Number(editing.resolutionDpi) || null,
                  colourProfile: editing.colourProfile || null,
                  bitDepth: Number(editing.bitDepth) || null,
                  fileNamingPattern: editing.fileNamingPattern || null,
                  ocrEnabled: editing.ocrEnabled,
                  ocrLanguage: editing.ocrLanguage || undefined,
                  notes: editing.notes || null,
                })
              }
            >
              Save
            </Button>
          </>
        }
      >
        {editing && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Capture operator" className="sm:col-span-2">
              <OperatorSelect
                value={editing.operatorId}
                onChange={(operatorId) => setEditing({ ...editing, operatorId })}
              />
            </Field>
            <Field label="Scanner or camera">
              <Input
                value={editing.captureDevice}
                onChange={(e) => setEditing({ ...editing, captureDevice: e.target.value })}
              />
            </Field>
            <Field label="Resolution (dpi)">
              <Input
                type="number"
                value={editing.resolutionDpi}
                onChange={(e) => setEditing({ ...editing, resolutionDpi: e.target.value })}
              />
            </Field>
            <Field label="Colour profile">
              <Input
                value={editing.colourProfile}
                onChange={(e) => setEditing({ ...editing, colourProfile: e.target.value })}
              />
            </Field>
            <Field label="Bit depth">
              <Input
                type="number"
                value={editing.bitDepth}
                onChange={(e) => setEditing({ ...editing, bitDepth: e.target.value })}
              />
            </Field>
            <Field label="File naming pattern" className="sm:col-span-2">
              <Input
                value={editing.fileNamingPattern}
                onChange={(e) => setEditing({ ...editing, fileNamingPattern: e.target.value })}
              />
            </Field>
            <Checkbox
              className="sm:col-span-2"
              label="Read the text of the scans (OCR)"
              checked={editing.ocrEnabled}
              onChange={(e) => setEditing({ ...editing, ocrEnabled: e.target.checked })}
            />
            {editing.ocrEnabled && (
              <Field label="OCR language" help="Tesseract language code, for example eng or eng+fra">
                <Input
                  value={editing.ocrLanguage}
                  onChange={(e) => setEditing({ ...editing, ocrLanguage: e.target.value })}
                />
              </Field>
            )}
            <Field label="Notes" className="sm:col-span-2">
              <Textarea
                rows={2}
                value={editing.notes}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
              />
            </Field>
          </div>
        )}
      </Dialog>
      <AddFromAccessionDialog
        open={fromAccession}
        batchId={id}
        invalidate={inval}
        onClose={() => setFromAccession(false)}
      />
    </div>
  );
}

/**
 * Adds every ready record made from one accession to the batch in one step. Only records that could be added one by
 * one are taken; recordings, records already in a batch and records past cataloguing are left out, and the result
 * lists each one left out with the reason.
 *
 * @param {object} props
 * @param {boolean} props.open Whether the dialog is open.
 * @param {string} props.batchId The batch.
 * @param {Array} props.invalidate Query keys to refresh after adding.
 * @param {() => void} props.onClose Closes the dialog.
 * @returns {JSX.Element}
 */
function AddFromAccessionDialog({ open, batchId, invalidate, onClose }) {
  const [accessionId, setAccessionId] = useState('');
  const [result, setResult] = useState(null);
  const accessions = useApi('accessions-with-records', '/accessions/with-records', null, { enabled: open });
  const list = accessions.data?.data ?? [];
  const add = useApiMutation(() => post(`/digitisation/batches/${batchId}/items/from-accession`, { accessionId }), {
    invalidate,
    onSuccess: (r) => setResult(r.data),
  });
  const close = () => {
    setAccessionId('');
    setResult(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Add records from an accession"
      description="Adds every record made from the accession that is ready for scanning. Anything not ready is left out and listed with the reason."
      footer={
        result ? (
          <Button onClick={close}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button disabled={!accessionId} loading={add.isPending} onClick={() => add.mutate()}>
              Add its records
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3 text-sm">
          <Alert tone={result.added.length ? 'success' : 'warning'}>
            {result.added.length
              ? `${result.added.length} record${result.added.length === 1 ? '' : 's'} added to the batch.`
              : 'No records were added.'}
          </Alert>
          {result.skipped.length > 0 && (
            <div>
              <p className="mb-1.5 font-medium">Left out ({result.skipped.length}):</p>
              <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line">
                {result.skipped.map((s) => (
                  <li key={s.id} className="px-3 py-2">
                    <span className="font-mono text-xs text-accent-700">{s.referenceCode}</span> {s.title}
                    <p className="text-xs text-ink-soft">This record {s.reason}.</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <Field label="Accession" help="Only accessions that already have records made from them are listed.">
          <Select
            value={accessionId}
            onChange={(e) => setAccessionId(e.target.value)}
            placeholder={
              accessions.isLoading ? 'Loading…' : list.length ? 'Choose an accession' : 'No accessions have records yet'
            }
          >
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.number} · {a.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </Dialog>
  );
}
