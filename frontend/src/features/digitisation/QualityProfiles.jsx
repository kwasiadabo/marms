/**
 * Capture standards (quality profiles): the resolution, colour, bit depth and file formats a project follows.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { useCan } from '../../hooks/useCan.js';
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  Textarea,
} from '../../components/ui/index.js';

const EMPTY = {
  name: '',
  materialType: '',
  minResolutionDpi: 400,
  colourMode: '',
  bitDepth: '',
  masterFormat: 'TIFF',
  accessFormat: 'JPEG',
  requiresColourTarget: false,
  notes: '',
};

/**
 * Lists the capture standards in use; those who manage digitisation can add one.
 *
 * @returns {JSX.Element}
 */
export function QualityProfiles() {
  const { can } = useCan();
  const [f, setF] = useState(null);
  const { data, isLoading, error, refetch } = useApi('quality-profiles', '/digitisation/quality-profiles');
  const create = useApiMutation((b) => post('/digitisation/quality-profiles', b), {
    success: 'Capture standard added',
    invalidate: ['quality-profiles'],
    onSuccess: () => setF(null),
  });
  const rows = data?.data || [];
  return (
    <div>
      {can('digitisation.manage') && (
        <div className="mb-3 flex justify-end">
          <Button size="sm" icon={Plus} onClick={() => setF(EMPTY)}>
            Add a capture standard
          </Button>
        </div>
      )}
      {isLoading && <Skeleton className="h-32" />}
      {error && <ErrorState error={error} onRetry={refetch} />}
      {!isLoading && !error && !rows.length && (
        <EmptyState
          title="No capture standards yet"
          description="A standard sets the resolution, colour and file formats a project captures to."
        />
      )}
      {rows.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-ink-soft">
              <tr>
                <th className="px-4 py-2 font-semibold">Standard</th>
                <th className="px-4 py-2 font-semibold">Material</th>
                <th className="px-4 py-2 font-semibold">Minimum resolution</th>
                <th className="px-4 py-2 font-semibold">Colour</th>
                <th className="px-4 py-2 font-semibold">Master / viewing copy</th>
                <th className="px-4 py-2 font-semibold">Colour target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((q) => (
                <tr key={q.id}>
                  <td className="px-4 py-2 font-semibold">
                    {q.name}
                    {q.notes && <span className="block text-xs font-normal text-ink-soft">{q.notes}</span>}
                  </td>
                  <td className="px-4 py-2">{q.materialType}</td>
                  <td className="px-4 py-2 tabular-nums">{q.minResolutionDpi} dpi</td>
                  <td className="px-4 py-2">
                    {[q.colourMode, q.bitDepth && `${q.bitDepth}-bit`].filter(Boolean).join(', ') || '—'}
                  </td>
                  <td className="px-4 py-2">{[q.masterFormat, q.accessFormat].filter(Boolean).join(' / ') || '—'}</td>
                  <td className="px-4 py-2">{q.requiresColourTarget ? 'Required' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Dialog
        open={Boolean(f)}
        onClose={() => setF(null)}
        size="lg"
        title="Add a capture standard"
        footer={
          <>
            <Button variant="secondary" onClick={() => setF(null)}>
              Cancel
            </Button>
            <Button
              disabled={!f?.name.trim() || !f?.materialType.trim() || !Number(f?.minResolutionDpi)}
              loading={create.isPending}
              onClick={() =>
                create.mutate({
                  ...f,
                  minResolutionDpi: Number(f.minResolutionDpi),
                  bitDepth: Number(f.bitDepth) || null,
                })
              }
            >
              Add standard
            </Button>
          </>
        }
      >
        {f && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Name" required>
              <Input
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
                placeholder="Bound volumes"
              />
            </Field>
            <Field label="Material" required>
              <Input
                value={f.materialType}
                onChange={(e) => setF({ ...f, materialType: e.target.value })}
                placeholder="Books and pamphlets"
              />
            </Field>
            <Field label="Minimum resolution (dpi)" required>
              <Input
                type="number"
                min={72}
                max={4800}
                value={f.minResolutionDpi}
                onChange={(e) => setF({ ...f, minResolutionDpi: e.target.value })}
              />
            </Field>
            <Field label="Colour mode">
              <Input
                value={f.colourMode}
                onChange={(e) => setF({ ...f, colourMode: e.target.value })}
                placeholder="24-bit colour"
              />
            </Field>
            <Field label="Bit depth">
              <Input type="number" value={f.bitDepth} onChange={(e) => setF({ ...f, bitDepth: e.target.value })} />
            </Field>
            <Field label="Master format">
              <Input value={f.masterFormat} onChange={(e) => setF({ ...f, masterFormat: e.target.value })} />
            </Field>
            <Field label="Viewing copy format">
              <Input value={f.accessFormat} onChange={(e) => setF({ ...f, accessFormat: e.target.value })} />
            </Field>
            <Checkbox
              className="self-end"
              label="A colour target must be captured"
              checked={f.requiresColourTarget}
              onChange={(e) => setF({ ...f, requiresColourTarget: e.target.checked })}
            />
            <Field label="Notes" className="sm:col-span-2">
              <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
            </Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}
