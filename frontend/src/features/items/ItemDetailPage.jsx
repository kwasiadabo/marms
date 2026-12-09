/**
 * Staff page for one item: its stage and the workflow actions the person may take, the catalogue form, the scans
 * (upload, order, OCR text, re-process, remove), its digitisation batch, and the item's history.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  FileText,
  RotateCcw,
  Trash2,
  Upload,
  ScanText,
  ScanLine,
} from 'lucide-react';
import { api, apiUrl, fieldErrors } from '../../lib/api.js';
import { useApi, useApiMutation, post, patch, put, del } from '../../lib/query.js';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { UploadProgress } from '../../components/forms/UploadProgress.jsx';
import {
  Alert,
  AccessBadge,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  PageLoader,
  StatusBadge,
  Tabs,
  Textarea,
  Input,
  Field,
} from '../../components/ui/index.js';
import { fmtBytes, fmtDateTime, humanize } from '../../utils/format.js';
import { ItemForm, toForm, toBody } from './ItemForm.jsx';
import { ItemSafeguarding } from '../safeguarding/ItemSafeguarding.jsx';
import { ITEM_ACTIONS, ITEM_TYPES } from './labels.js';

const STAGES = ['registered', 'cataloguing', 'digitisation', 'awaiting_approval', 'published'];
const STAGE_LABELS = ['Received', 'Described', 'Digitisation', 'Review', 'Available'];

/**
 * Shows where the item is in the workflow as a row of steps.
 *
 * @param {object} props
 * @param {string} props.status Current status.
 * @returns {JSX.Element}
 */
function StageBar({ status }) {
  const at = STAGES.indexOf(status);
  return (
    <ol className="mb-6 grid grid-cols-5 gap-1 text-[11.5px] font-semibold" aria-label="Workflow stage">
      {STAGE_LABELS.map((label, i) => (
        <li key={label} className="min-w-0">
          <div
            className={`h-1.5 rounded-full ${status === 'withdrawn' ? 'bg-line' : i <= at ? 'bg-brand-600' : 'bg-line'}`}
          />
          <span className={`mt-1 block truncate ${i === at ? 'text-brand-800' : 'text-ink-soft'}`}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Dialog for one scan: its label, and the OCR text approved for search with the state of its page-by-page review.
 * The text itself is corrected and approved on the OCR review page.
 *
 * @param {object} props
 * @param {object} props.item The item.
 * @param {object|null} props.file The scan, or null when closed.
 * @param {() => void} props.onClose Called to close it.
 * @returns {JSX.Element}
 */
function OcrDialog({ item, file, onClose }) {
  const { can } = useCan();
  const ocr = useApi(['ocr', file?.id], file ? `/items/${item.id}/files/${file.id}/ocr` : null);
  const [label, setLabel] = useState('');
  useEffect(() => {
    if (file) setLabel(file.label || '');
  }, [file]);
  const save = useApiMutation((b) => patch(`/items/${item.id}/files/${file.id}`, b), {
    success: 'Scan updated',
    invalidate: [
      ['item', item.id],
      ['ocr', file?.id],
    ],
    onSuccess: onClose,
  });
  const editable = item.canEditFiles || item.availableActions.includes('withdraw');
  const o = ocr.data?.data;
  const review = o?.review;
  return (
    <Dialog
      open={Boolean(file)}
      onClose={onClose}
      size="xl"
      title={file ? `Scan ${file.sequence}: ${file.originalFilename}` : ''}
      description={
        o?.ocrConfidence
          ? `OCR by ${o.ocrEngine || 'Tesseract'}, average confidence ${Math.round(o.ocrConfidence)}%. Machine-read text becomes searchable once its pages are approved.`
          : 'Machine-read text becomes searchable once its pages are approved.'
      }
      footer={
        <>
          {o?.ocrStatus === 'succeeded' && can('ocr.review') && (
            <Link
              to={`/staff/ocr/${file?.id}`}
              className="mr-auto inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
            >
              <ScanText className="h-4 w-4" aria-hidden /> Review the OCR text page by page
            </Link>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {editable && (
            <Button loading={save.isPending} onClick={() => save.mutate({ label: label || null })}>
              Save label
            </Button>
          )}
        </>
      }
    >
      {file && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <a
            href={apiUrl(`/api/v1/items/${item.id}/files/${file.id}/view`)}
            target="_blank"
            rel="noreferrer"
            className="block"
          >
            {file.mediaType === 'application/pdf' ? (
              <span className="flex h-64 items-center justify-center rounded-lg border border-line bg-canvas text-sm font-semibold text-brand-700">
                <FileText className="mr-2 h-5 w-5" /> Open the PDF
              </span>
            ) : (
              <img
                src={apiUrl(`/api/v1/items/${item.id}/files/${file.id}/view`)}
                alt={`Scan ${file.sequence}`}
                className="max-h-[60vh] w-full rounded-lg border border-line object-contain"
              />
            )}
          </a>
          <div className="space-y-3">
            <Field label="Label" help="For example Cover, Page 3 or Verso">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} disabled={!editable} maxLength={255} />
            </Field>
            {review && review.pages > 0 && (
              <p className="text-sm">
                <span className="font-semibold">
                  {review.approved} of {review.pages} page{review.pages === 1 ? '' : 's'} approved for search
                </span>
                {review.needsReview > 0 && (
                  <span className="text-ink-soft"> · {review.needsReview} flagged to check</span>
                )}
              </p>
            )}
            <Field label="Searchable text">
              <Textarea
                rows={12}
                readOnly
                value={o?.ocrText || ''}
                placeholder={o?.ocrStatus === 'succeeded' ? 'No pages approved yet.' : 'This scan has no OCR text.'}
              />
            </Field>
            {file.ocrCheckedAt && (
              <p className="text-xs text-ink-soft">
                Every page approved; finished by {file.ocrCheckedBy?.fullName} on {fmtDateTime(file.ocrCheckedAt)}
              </p>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

/**
 * The scans tab: an upload area while scans can change, and the list of scans with their processing state.
 *
 * @param {object} props
 * @param {object} props.item The item with its scans.
 * @returns {JSX.Element}
 */
function ScansPanel({ item }) {
  const [progress, setProgress] = useState(null);
  const [ocrFile, setOcrFile] = useState(null);
  const [removing, setRemoving] = useState(null);
  const files = item.files;
  const inval = [['item', item.id], 'items'];
  const upload = useApiMutation(
    (list) => {
      const fd = new FormData();
      [...list].forEach((f) => fd.append('files', f));
      return api
        .post(`/items/${item.id}/files`, fd, {
          onUploadProgress: (e) => setProgress(Math.round((e.loaded / (e.total || 1)) * 100)),
        })
        .then((r) => r.data);
    },
    {
      success: (r) => `${r.data.length} scan${r.data.length === 1 ? '' : 's'} uploaded; processing has started`,
      invalidate: inval,
      onSuccess: () => setProgress(null),
      onError: () => setProgress(null),
    },
  );
  const reorder = useApiMutation((fileIds) => put(`/items/${item.id}/files/order`, { fileIds }), { invalidate: inval });
  const reprocess = useApiMutation((id) => post(`/items/${item.id}/files/${id}/reprocess`, {}), {
    success: 'Processing again',
    invalidate: inval,
  });
  const remove = useApiMutation((id) => del(`/items/${item.id}/files/${id}`), {
    success: 'Scan removed',
    invalidate: inval,
    onSuccess: () => setRemoving(null),
  });
  const processing = files.some((f) => f.status === 'processing');
  // While scans are being processed, refresh the item every few seconds to show their progress.
  useApi(['item', item.id], `/items/${item.id}`, undefined, {
    enabled: processing,
    refetchInterval: processing ? 3000 : false,
  });
  /**
   * Moves a scan one place up or down.
   *
   * @param {number} i Index of the scan.
   * @param {number} by -1 to move up, 1 to move down.
   */
  const move = (i, by) => {
    const ids = files.map((f) => f.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    reorder.mutate(ids);
  };
  return (
    <Card>
      <CardHeader
        title="Scans"
        description={
          item.canEditFiles
            ? 'JPEG, PNG, TIFF, WebP or PDF. Each scan is checked for malware, given a viewing copy and read by OCR.'
            : 'Scans can be changed while the record is being described or digitised.'
        }
      />
      {item.canEditFiles && (
        <CardBody className="border-b border-line">
          <label
            className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line px-4 py-6 text-sm text-ink-soft hover:border-brand-300"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files.length) upload.mutate([...e.dataTransfer.files]);
            }}
          >
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.tif,.tiff,.webp,.pdf"
              className="sr-only"
              onChange={(e) => {
                // Copy the list first: clearing the input (so the same file can be chosen again) empties it.
                const chosen = [...e.target.files];
                e.target.value = '';
                if (chosen.length) upload.mutate(chosen);
              }}
            />
            <Upload className="mb-2 h-5 w-5" />
            <span className="font-semibold text-brand-700">Choose scans</span> or drop them here
          </label>
          {progress !== null && <UploadProgress percent={progress} label="Uploading scans" />}
        </CardBody>
      )}
      {files.length === 0 ? (
        <EmptyState
          title="No scans yet"
          description={item.needsDigitisation ? 'This record is to be digitised.' : undefined}
        />
      ) : (
        <ul className="divide-y divide-line">
          {files.map((f, i) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="w-6 text-xs font-semibold text-ink-soft">{f.sequence}</span>
              {f.status === 'ready' && f.mediaType !== 'application/pdf' ? (
                <img
                  src={apiUrl(`/api/v1/items/${item.id}/files/${f.id}/thumbnail`)}
                  alt=""
                  className="h-14 w-11 rounded border border-line object-cover"
                  loading="lazy"
                />
              ) : (
                <span className="flex h-14 w-11 items-center justify-center rounded border border-line bg-canvas">
                  <FileText className="h-4 w-4 text-ink-soft" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{f.label || f.originalFilename}</p>
                <p className="text-xs text-ink-soft">
                  {f.originalFilename} · {fmtBytes(f.sizeBytes)}
                  {f.pageCount > 1 ? ` · ${f.pageCount} pages` : ''}
                  {f.width ? ` · ${f.width}×${f.height}` : ''}
                </p>
                {f.processingError && <p className="text-xs text-red-700">{f.processingError}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={f.status} />
                {f.status === 'ready' && (
                  <Badge tone={f.malwareStatus === 'clean' ? 'green' : 'amber'}>
                    {f.malwareStatus === 'clean' ? 'Scan clean' : `Malware scan ${humanize(f.malwareStatus)}`}
                  </Badge>
                )}
                {f.status === 'ready' && f.ocrStatus !== 'not_applicable' && (
                  <Badge tone={f.ocrCheckedAt ? 'green' : f.ocrStatus === 'failed' ? 'red' : 'neutral'}>
                    {f.ocrCheckedAt
                      ? 'OCR approved'
                      : f.ocrStatus === 'succeeded'
                        ? 'OCR to review'
                        : `OCR ${humanize(f.ocrStatus)}`}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1">
                {f.status === 'ready' && (
                  <Button size="sm" variant="secondary" onClick={() => setOcrFile(f)}>
                    View
                  </Button>
                )}
                {f.status === 'failed' && item.canEditFiles && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={RotateCcw}
                    loading={reprocess.isPending}
                    onClick={() => reprocess.mutate(f.id)}
                  >
                    Retry
                  </Button>
                )}
                {item.canEditFiles && (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Move up"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Move down"
                      disabled={i === files.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove ${f.originalFilename}`}
                      onClick={() => setRemoving(f)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <OcrDialog item={item} file={ocrFile} onClose={() => setOcrFile(null)} />
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title="Remove this scan?"
        description={removing ? `${removing.originalFilename} will no longer belong to this record.` : ''}
        confirmLabel="Remove scan"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate(removing.id)}
      />
    </Card>
  );
}

/**
 * The item's history, newest first.
 *
 * @param {object} props
 * @param {object[]} props.events History entries.
 * @returns {JSX.Element}
 */
function History({ events }) {
  return (
    <Card>
      <CardBody>
        <ol className="relative space-y-4 border-l border-line pl-5">
          {events.map((e) => (
            <li key={e.id} className="relative">
              <span
                className="absolute -left-[26px] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-600 ring-1 ring-brand-200"
                aria-hidden
              />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold">{ITEM_ACTIONS[e.action]?.label || humanize(e.action)}</span>
                {e.toStatus && <StatusBadge status={e.toStatus} />}
              </div>
              <p className="text-xs text-ink-soft">
                {e.user?.fullName || 'System'} · {fmtDateTime(e.createdAt)}
              </p>
              {e.note && <p className="mt-1 whitespace-pre-line text-sm">{e.note}</p>}
              {e.details?.fields && (
                <p className="mt-1 text-xs text-ink-soft">Changed: {e.details.fields.map(humanize).join(', ')}</p>
              )}
              {e.details?.count && <p className="mt-1 text-xs text-ink-soft">{e.details.count} scan(s)</p>}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

/**
 * Renders the item page.
 *
 * @returns {JSX.Element}
 */
export default function ItemDetailPage() {
  const { id } = useParams();
  const { canAny } = useCan();
  const [search, setSearch] = useSearchParams();
  const tab = search.get('tab') || 'catalogue';
  const { data, isLoading, error, refetch } = useApi(['item', id], `/items/${id}`);
  const item = data?.data;
  const original = useMemo(() => (item ? toForm(item) : null), [item]);
  const [values, setValues] = useState(null);
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(null);
  useEffect(() => {
    if (original) setValues(original);
  }, [original]);
  const dirty = Boolean(values && original && JSON.stringify(values) !== JSON.stringify(original));
  useUnsavedChanges(dirty);
  const inval = [['item', id], 'items', 'dashboard'];
  const save = useApiMutation((body) => patch(`/items/${id}`, body), {
    success: 'Description saved',
    invalidate: inval,
    onSuccess: () => setErrors({}),
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const transition = useApiMutation((b) => post(`/items/${id}/transition`, b), {
    success: (r) => `Now ${humanize(r.data.status).toLowerCase()}`,
    invalidate: inval,
    onSuccess: () => setPending(null),
  });
  if (isLoading || !values) return error ? <ErrorState error={error} onRetry={refetch} /> : <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  /**
   * Starts a workflow action: actions that need a note open the dialog; approval and withdrawal ask for
   * confirmation; others run straight away. Unsaved catalogue changes must be saved first.
   *
   * @param {string} action The action.
   */
  const start = (action) => {
    if (dirty) return;
    if (
      ITEM_ACTIONS[action].note ||
      ['approve', 'send_to_digitisation', 'submit_for_approval', 'finish_digitisation'].includes(action)
    )
      setPending(action);
    else transition.mutate({ action });
  };
  const pendingDef = pending ? ITEM_ACTIONS[pending] : null;
  const confirmText = {
    approve:
      item.accessLevel === 'open'
        ? 'The description and the scans will appear on the public portal.'
        : item.accessLevel === 'staff_only'
          ? 'The record is staff only, so it will not appear on the public portal.'
          : 'The description will appear on the public portal; the scans will not.',
    send_to_digitisation: 'The Digitisation Officers will be told the record is ready to scan.',
    submit_for_approval: 'The Senior Archivist will be asked to approve it.',
    finish_digitisation: item.missing.length
      ? 'The description is not complete yet, so the record will go back for description.'
      : 'The record will go for approval.',
  };
  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: 'Records', to: '/staff/items' },
          ...(item.unit ? [{ label: item.unit.code, to: `/staff/units/${item.unit.id}` }] : []),
          { label: item.archivalReference || item.referenceCode },
        ]}
        eyebrow={`${item.archivalReference || 'No archival reference yet'} · ${ITEM_TYPES[item.itemType]} · ${item.referenceCode}`}
        title={item.title}
        meta={
          <>
            <StatusBadge status={item.status} />
            <AccessBadge level={item.accessLevel} />
            {item.unit && (
              <Badge tone="brand">
                {item.unit.code} · {item.unit.name}
              </Badge>
            )}
            {item.accessLevel === 'closed' && item.closedUntil && (
              <span className="text-xs text-ink-soft">Closed until {item.closedUntil}</span>
            )}
            {item.requestCount > 0 && <Badge>{item.requestCount} request(s)</Badge>}
            {item.recording && canAny('av.manage', 'av.transcribe', 'av.translate', 'av.review') && (
              <Link
                to={`/staff/recordings/${item.recording.id}`}
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                Transcription and translation
              </Link>
            )}
            {item.accession &&
              (canAny('accessions.create', 'accessions.approve') ? (
                <Link
                  to={`/staff/accessions/${item.accession.id}?tab=lines`}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  From accession {item.accession.number}
                </Link>
              ) : (
                <span className="text-xs text-ink-soft">From accession {item.accession.number}</span>
              ))}
          </>
        }
        actions={
          <>
            {item.status === 'published' && item.accessLevel !== 'staff_only' && (
              <Button variant="ghost" size="sm" icon={ExternalLink} to={`/items/${item.id}`}>
                Public page
              </Button>
            )}
            {item.availableActions.map((a) => (
              <Button
                key={a}
                size="sm"
                variant={ITEM_ACTIONS[a].tone}
                disabled={dirty}
                title={dirty ? 'Save your changes first' : undefined}
                onClick={() => start(a)}
              >
                {ITEM_ACTIONS[a].label}
              </Button>
            ))}
          </>
        }
      />
      <StageBar status={item.status} />
      {item.digitisationBatch && (
        <Alert
          tone="brand"
          icon={ScanLine}
          className="mb-4"
          title={`In digitisation batch ${item.digitisationBatch.batchNumber}`}
        >
          The batch moves this record on when it is completed: to review, or back to description if it is incomplete.
          Until then its own digitisation and approval buttons are hidden.{' '}
          {canAny('digitisation.manage', 'digitisation.capture', 'digitisation.qa') && (
            <Link className="font-semibold underline" to={`/staff/digitisation/batches/${item.digitisationBatch.id}`}>
              Open the batch
            </Link>
          )}
        </Alert>
      )}
      {item.returnNote && item.status === 'cataloguing' && (
        <Alert tone="warning" className="mb-4" title="Returned for changes">
          {item.returnNote}
        </Alert>
      )}
      {item.status === 'withdrawn' && (
        <Alert tone="danger" className="mb-4" title="Withdrawn">
          {item.withdrawalReason}{' '}
          {item.withdrawnBy && `(${item.withdrawnBy.fullName}, ${fmtDateTime(item.withdrawnAt)})`}
        </Alert>
      )}
      {item.missing.length > 0 && !['published', 'withdrawn'].includes(item.status) && (
        <Alert tone="info" className="mb-4" title="Needed before approval">
          {item.missing.map((m) => m.label).join(', ')}
        </Alert>
      )}
      <Tabs
        className="mb-4"
        value={tab}
        onChange={(t) => setSearch({ tab: t }, { replace: true })}
        tabs={[
          { value: 'catalogue', label: 'Description' },
          { value: 'scans', label: 'Scans', count: item.files.length },
          { value: 'safeguarding', label: 'Safeguarding' },
          { value: 'history', label: 'History', count: item.events.length },
        ]}
      />
      {tab === 'catalogue' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ ...toBody(values, original), version: item.version });
          }}
        >
          <ItemForm
            values={values}
            onChange={setValues}
            errors={errors}
            readOnly={!item.canEdit}
            missing={item.missing.map((m) => m.field)}
            shelf={item.shelf}
            unit={item.unit}
            recordClass={item.recordClass}
          />
          {item.canEdit && (
            <div className="sticky bottom-0 mt-6 flex items-center justify-end gap-2 border-t border-line bg-white/95 py-3 backdrop-blur">
              {dirty && <span className="mr-auto text-sm text-ink-soft">Unsaved changes</span>}
              <Button variant="secondary" disabled={!dirty} onClick={() => setValues(original)}>
                Discard changes
              </Button>
              <Button type="submit" loading={save.isPending} disabled={!dirty}>
                Save description
              </Button>
            </div>
          )}
        </form>
      )}
      {tab === 'scans' && <ScansPanel item={item} />}
      {tab === 'safeguarding' && <ItemSafeguarding item={item} />}
      {tab === 'history' && <History events={item.events} />}
      <ConfirmDialog
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        title={pendingDef ? `${pendingDef.label}?` : ''}
        description={pending ? confirmText[pending] : undefined}
        confirmLabel={pendingDef?.label}
        tone={pendingDef?.tone === 'danger' ? 'danger' : 'primary'}
        requireReason={pendingDef?.note ? true : false}
        reasonLabel={pendingDef?.note}
        loading={transition.isPending}
        onConfirm={({ reason }) => transition.mutate({ action: pending, note: reason })}
      />
    </div>
  );
}
