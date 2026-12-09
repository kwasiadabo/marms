/**
 * A digitisation project and its batches (ported from UG-ARMS).
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import { useApi, useApiMutation, post, patch } from '../../lib/query.js';
import { useCan } from '../../hooks/useCan.js';
import { useAuth } from '../../store/auth.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  Dialog,
  ErrorState,
  Field,
  Input,
  MetaList,
  PageLoader,
  Badge,
  StatusBadge,
  Textarea,
} from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { PRIORITIES, DigStatus, Progress, OperatorSelect } from './shared.jsx';
import { UnitSelect } from '../units/UnitSelect.jsx';

const STATUS_BUTTON = {
  approved: 'Approve project',
  active: 'Mark active',
  completed: 'Complete project',
  cancelled: 'Cancel project',
};

/**
 * Shows a project with its capture standard and batches. Those who manage digitisation move the project through
 * its statuses (someone other than the proposer approves it) and, once it is approved, plan batches with their
 * capture settings and operator, who is told.
 *
 * @returns {JSX.Element}
 */
export default function ProjectDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useCan();
  const me = useAuth((s) => s.user);
  const [status, setStatus] = useState(null);
  const [batch, setBatch] = useState(null);
  const [unitId, setUnitId] = useState(null);
  const { data, isLoading, error, refetch } = useApi(['dig-project', id], `/digitisation/projects/${id}`);
  const change = useApiMutation((b) => post(`/digitisation/projects/${id}/status`, b), {
    success: 'Project updated',
    invalidate: [['dig-project', id], 'digitisation-projects'],
    onSuccess: () => setStatus(null),
  });
  const move = useApiMutation((b) => patch(`/digitisation/projects/${id}`, b), {
    success: 'Record group changed',
    invalidate: [['dig-project', id], 'digitisation-projects', 'units'],
    onSuccess: () => setUnitId(null),
  });
  const create = useApiMutation((b) => post(`/digitisation/projects/${id}/batches`, b), {
    success: 'Batch planned',
    invalidate: ['digitisation-batches'],
    onSuccess: (r) => navigate(`/staff/digitisation/batches/${r.data.id}`),
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const p = data.data;
  const manage = can('digitisation.manage');
  // The statuses this person may move the project to now, from the server's project workflow.
  const next = p.availableStatuses;
  const q = p.qualityProfile;
  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: 'Digitisation', to: '/staff/digitisation?tab=projects' }, { label: p.code }]}
        eyebrow={p.code}
        title={p.title}
        meta={
          <>
            <StatusBadge status={p.status} />
            {p.unit && <Badge tone="brand">{p.unit.name}</Badge>}
            <span className="text-sm text-ink-soft">{PRIORITIES[p.priority]} priority</span>
          </>
        }
        actions={
          manage && (
            <>
              {next.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={s === 'cancelled' ? 'ghost' : s === 'approved' ? 'primary' : 'secondary'}
                  onClick={() => setStatus(s)}
                >
                  {STATUS_BUTTON[s]}
                </Button>
              ))}
              {['approved', 'active'].includes(p.status) && (
                <Button
                  size="sm"
                  icon={Plus}
                  onClick={() =>
                    setBatch({
                      operatorId: '',
                      resolutionDpi: q?.minResolutionDpi || 400,
                      colourProfile: q?.colourMode || '',
                      bitDepth: q?.bitDepth || '',
                      captureDevice: '',
                      fileNamingPattern: `${p.code.replace(/\W+/g, '_')}_{ref}_{page:3}`,
                      ocrEnabled: true,
                      ocrLanguage: 'eng',
                      notes: '',
                    })
                  }
                >
                  Plan a batch
                </Button>
              )}
            </>
          )
        }
      />
      {p.status === 'proposed' && (
        <Alert className="mb-4">
          This project is waiting for approval by someone who manages digitisation
          {p.createdById === me?.id ? ' other than you, as you proposed it' : ''}. Batches can be planned once it is
          approved.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title="Batches" />
          <ul className="divide-y divide-line">
            {p.batches.map((b) => (
              <li key={b.id}>
                <Link
                  to={`/staff/digitisation/batches/${b.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-canvas"
                >
                  <span>
                    <span className="font-mono text-xs text-accent-700">{b.batchNumber}</span>
                    <span className="block text-sm">
                      {b.operator?.fullName || 'No operator yet'} · {b.progress.items} item
                      {b.progress.items === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <Progress value={b.progress.percentComplete} />
                    <DigStatus status={b.status} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {!p.batches.length && <CardBody className="text-sm text-ink-soft">No batches yet.</CardBody>}
        </Card>
        <Card>
          <CardHeader title="Project" />
          <CardBody>
            <MetaList
              columns={1}
              items={[
                {
                  label: 'Record group',
                  value: (
                    <span className="flex items-center gap-2">
                      {p.unit ? `${p.unit.name} (${p.unit.code})${p.unit.active ? '' : ', retired'}` : 'Not set'}
                      {manage && (
                        <Button
                          size="icon"
                          variant="ghost"
                          icon={Pencil}
                          aria-label="Change the record group"
                          title="Change the record group"
                          onClick={() => setUnitId(p.unitId || '')}
                        />
                      )}
                    </span>
                  ),
                },
                {
                  label: 'Capture standard',
                  value:
                    q &&
                    [
                      q.name,
                      `${q.minResolutionDpi} dpi`,
                      q.colourMode,
                      q.bitDepth && `${q.bitDepth}-bit`,
                      q.masterFormat && `master ${q.masterFormat}`,
                      q.accessFormat && `viewing copy ${q.accessFormat}`,
                    ]
                      .filter(Boolean)
                      .join(', '),
                },
                { label: 'Description', value: p.description },
                { label: 'Start date', value: p.startDate && fmtDate(p.startDate) },
                { label: 'Target date', value: p.targetDate && fmtDate(p.targetDate) },
                { label: 'Proposed by', value: p.createdBy && `${p.createdBy.fullName}, ${fmtDate(p.createdAt)}` },
                { label: 'Approved by', value: p.approvedBy && `${p.approvedBy.fullName}, ${fmtDate(p.approvedAt)}` },
              ]}
            />
          </CardBody>
        </Card>
      </div>
      <ConfirmDialog
        open={Boolean(status)}
        onClose={() => setStatus(null)}
        title={`${STATUS_BUTTON[status] || ''}?`}
        description={
          status === 'cancelled'
            ? 'Batches not yet started are closed with the project.'
            : status === 'completed'
              ? 'Every batch must be completed or failed first.'
              : undefined
        }
        requireReason="optional"
        tone={status === 'cancelled' ? 'danger' : 'primary'}
        loading={change.isPending}
        onConfirm={({ reason }) => change.mutate({ status, reason })}
      />
      <Dialog
        open={unitId !== null}
        onClose={() => setUnitId(null)}
        title="Change the record group"
        description="The archive record group this project belongs to."
        footer={
          <>
            <Button variant="secondary" onClick={() => setUnitId(null)}>
              Cancel
            </Button>
            <Button
              disabled={!unitId || unitId === p.unitId}
              loading={move.isPending}
              onClick={() => move.mutate({ unitId })}
            >
              Save
            </Button>
          </>
        }
      >
        <Field label="Record group" required>
          <UnitSelect value={unitId || ''} current={p.unit} onChange={(e) => setUnitId(e.target.value)} />
        </Field>
      </Dialog>
      <Dialog
        open={Boolean(batch)}
        onClose={() => setBatch(null)}
        size="lg"
        title="Plan a batch"
        description="Record the capture settings. The operator is told when the batch is assigned."
        footer={
          <>
            <Button variant="secondary" onClick={() => setBatch(null)}>
              Cancel
            </Button>
            <Button
              loading={create.isPending}
              onClick={() =>
                create.mutate({
                  operatorId: batch.operatorId || null,
                  captureDevice: batch.captureDevice || null,
                  resolutionDpi: Number(batch.resolutionDpi) || null,
                  colourProfile: batch.colourProfile || null,
                  bitDepth: Number(batch.bitDepth) || null,
                  fileNamingPattern: batch.fileNamingPattern || null,
                  ocrEnabled: batch.ocrEnabled,
                  ocrLanguage: batch.ocrLanguage || undefined,
                  notes: batch.notes || null,
                })
              }
            >
              Plan batch
            </Button>
          </>
        }
      >
        {batch && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Capture operator"
              className="sm:col-span-2"
              help="Someone else reviews the quality of their work."
            >
              <OperatorSelect value={batch.operatorId} onChange={(operatorId) => setBatch({ ...batch, operatorId })} />
            </Field>
            <Field label="Scanner or camera">
              <Input
                value={batch.captureDevice}
                onChange={(e) => setBatch({ ...batch, captureDevice: e.target.value })}
              />
            </Field>
            <Field label="Resolution (dpi)">
              <Input
                type="number"
                value={batch.resolutionDpi}
                onChange={(e) => setBatch({ ...batch, resolutionDpi: e.target.value })}
              />
            </Field>
            <Field label="Colour profile">
              <Input
                value={batch.colourProfile}
                onChange={(e) => setBatch({ ...batch, colourProfile: e.target.value })}
                placeholder="Adobe RGB (1998)"
              />
            </Field>
            <Field label="Bit depth">
              <Input
                type="number"
                value={batch.bitDepth}
                onChange={(e) => setBatch({ ...batch, bitDepth: e.target.value })}
              />
            </Field>
            <Field label="File naming pattern" className="sm:col-span-2">
              <Input
                value={batch.fileNamingPattern}
                onChange={(e) => setBatch({ ...batch, fileNamingPattern: e.target.value })}
              />
            </Field>
            <Checkbox
              className="sm:col-span-2"
              label="Read the text of the scans (OCR)"
              checked={batch.ocrEnabled}
              onChange={(e) => setBatch({ ...batch, ocrEnabled: e.target.checked })}
            />
            {batch.ocrEnabled && (
              <Field label="OCR language" help="Tesseract language code, for example eng or eng+fra">
                <Input
                  value={batch.ocrLanguage}
                  onChange={(e) => setBatch({ ...batch, ocrLanguage: e.target.value })}
                />
              </Field>
            )}
            <Field label="Notes" className="sm:col-span-2">
              <Textarea rows={2} value={batch.notes} onChange={(e) => setBatch({ ...batch, notes: e.target.value })} />
            </Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}
