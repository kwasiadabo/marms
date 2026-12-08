/**
 * Units page: the library's units (sections or departments) that items and digitisation projects belong to. Those
 * who manage units (the Administrator and the Senior Archivist) add them, rename or recode them, retire units no longer
 * in use (they disappear from the dropdowns, but records already in them keep them) and delete units nothing has
 * ever belonged to.
 *
 * @author Kwasi Adabo Boakye
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, Building2, FileDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { post, patch, del, useApiMutation } from '../../lib/query.js';
import { download, fieldErrors } from '../../lib/api.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageLoader,
  Textarea,
} from '../../components/ui/index.js';
import { useUnits } from './units.js';

const EMPTY = { code: '', name: '', description: '' };

/**
 * Says how many items and projects belong to a unit.
 *
 * @param {{ itemCount: number, projectCount: number }} u The unit.
 * @returns {string}
 */
const usage = (u) =>
  [
    `${u.itemCount} item${u.itemCount === 1 ? '' : 's'}`,
    `${u.projectCount} digitisation project${u.projectCount === 1 ? '' : 's'}`,
  ].join(' · ');

/**
 * Dialog for adding a unit or changing one.
 *
 * @param {object} props
 * @param {object|null} props.unit The unit being edited, an empty object for a new unit, or null when closed.
 * @param {() => void} props.onClose Closes the dialog.
 * @returns {JSX.Element}
 */
function UnitDialog({ unit, onClose }) {
  const editing = Boolean(unit?.id);
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [openedFor, setOpenedFor] = useState(null);
  // Reset the form each time the dialog opens for a different unit.
  if (unit !== openedFor) {
    setOpenedFor(unit);
    setValues(unit ? { code: unit.code ?? '', name: unit.name ?? '', description: unit.description ?? '' } : EMPTY);
    setErrors({});
  }
  const save = useApiMutation((body) => (editing ? patch(`/units/${unit.id}`, body) : post('/units', body)), {
    success: (r) => (editing ? `${r.data.name} saved` : `${r.data.name} added`),
    invalidate: ['units', 'items', 'digitisation-projects'],
    onSuccess: onClose,
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const bind = (k) => ({
    value: values[k],
    onChange: (e) => setValues({ ...values, [k]: e.target.value }),
    invalid: Boolean(errors[k]),
  });
  return (
    <Dialog
      open={Boolean(unit)}
      onClose={onClose}
      title={editing ? 'Change record group' : 'Add a record group'}
      description={
        editing
          ? 'Renaming a record group changes it on every record and project in it.'
          : 'Staff will choose it when they register a record or propose a digitisation project.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="unit-form"
            loading={save.isPending}
            disabled={!values.name.trim() || !values.code.trim()}
          >
            {editing ? 'Save' : 'Add record group'}
          </Button>
        </>
      }
    >
      <form
        id="unit-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            code: values.code.trim(),
            name: values.name.trim(),
            description: values.description.trim() || null,
          });
        }}
      >
        <Field label="Name" required error={errors.name}>
          <Input {...bind('name')} maxLength={200} autoFocus placeholder="Kumasi Traditional Council" />
        </Field>
        <Field label="Code" required error={errors.code} help="The code used in references, such as MAG 1 or MAG 9/A2.">
          <Input {...bind('code')} maxLength={20} placeholder="MAG 1" className="uppercase" />
        </Field>
        <Field label="Description" error={errors.description}>
          <Textarea {...bind('description')} rows={3} maxLength={1000} placeholder="Optional, for staff" />
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Renders the units page.
 *
 * @returns {JSX.Element}
 */
export default function UnitsPage() {
  const { data, isLoading, error, refetch } = useUnits(true);
  const [q, setQ] = useState('');
  const [showRetired, setShowRetired] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [downloading, setDownloading] = useState(null);
  /**
   * Downloads the archives index of every unit, or of one.
   *
   * @param {string} [unitId] The unit.
   * @returns {Promise<void>}
   */
  const downloadIndex = async (unitId) => {
    setDownloading(unitId ?? 'all');
    try {
      await download(`/units/class-list${unitId ? `?unitId=${unitId}` : ''}`);
    } finally {
      setDownloading(null);
    }
  };
  const units = useMemo(() => data?.data ?? [], [data]);
  const retiredCount = units.filter((u) => !u.active).length;
  const shown = units.filter(
    (u) =>
      (showRetired || u.active) &&
      (!q || `${u.name} ${u.code} ${u.description ?? ''}`.toLowerCase().includes(q.toLowerCase())),
  );
  const change = useApiMutation(
    ({ unit, action }) =>
      action === 'delete' ? del(`/units/${unit.id}`) : patch(`/units/${unit.id}`, { active: action === 'restore' }),
    {
      success: (_, { unit, action }) =>
        `${unit.name} ${action === 'delete' ? 'deleted' : action === 'retire' ? 'retired' : 'back in use'}`,
      invalidate: ['units'],
      onSuccess: () => setConfirm(null),
    },
  );

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const used = (u) => u.itemCount + u.projectCount > 0;
  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Record groups"
        description="The archive's record groups. Every record and digitisation project belongs to one, chosen from this list."
        actions={
          <>
            <Button
              variant="secondary"
              icon={FileDown}
              loading={downloading === 'all'}
              onClick={() => downloadIndex()}
              title="A Word document listing every record group's records location by location"
            >
              Class list
            </Button>
            <Button icon={Plus} onClick={() => setEditing({})}>
              Add a record group
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <SearchInput value={q} onChange={setQ} placeholder="Find a record group" />
        {retiredCount > 0 && (
          <Checkbox
            label={`Show retired record groups (${retiredCount})`}
            checked={showRetired}
            onChange={(e) => setShowRetired(e.target.checked)}
          />
        )}
      </div>

      {!units.length ? (
        <Card>
          <EmptyState
            icon={Building2}
            title="No record groups yet"
            description="Add the archive's record groups. Once there is one, every new record and digitisation project must say which record group it belongs to."
            action={
              <Button icon={Plus} onClick={() => setEditing({})}>
                Add a record group
              </Button>
            }
          />
        </Card>
      ) : !shown.length ? (
        <Card>
          <EmptyState title="No record groups match" description="Try another word, or show retired record groups." />
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {shown.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                <span className="w-24 shrink-0 font-mono text-xs font-semibold text-accent-700">{u.code}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    <Link to={`/staff/units/${u.id}`} className="hover:underline">
                      {u.name}
                    </Link>{' '}
                    {!u.active && <Badge tone="neutral">Retired</Badge>}
                  </p>
                  {u.description && <p className="text-xs text-ink-soft">{u.description}</p>}
                  <p className="text-xs text-ink-soft">{usage(u)}</p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    icon={FileDown}
                    loading={downloading === u.id}
                    aria-label={`Download the class list of ${u.name}`}
                    title="Class list of this record group"
                    onClick={() => downloadIndex(u.id)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    icon={Pencil}
                    aria-label={`Change ${u.name}`}
                    title="Change"
                    onClick={() => setEditing(u)}
                  />
                  {u.active ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      icon={Archive}
                      aria-label={`Retire ${u.name}`}
                      title="Retire"
                      onClick={() => setConfirm({ unit: u, action: 'retire' })}
                    />
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      icon={ArchiveRestore}
                      aria-label={`Bring ${u.name} back into use`}
                      title="Bring back into use"
                      onClick={() => change.mutate({ unit: u, action: 'restore' })}
                    />
                  )}
                  {!used(u) && (
                    <Button
                      variant="ghost"
                      size="icon"
                      icon={Trash2}
                      aria-label={`Delete ${u.name}`}
                      title="Delete"
                      onClick={() => setConfirm({ unit: u, action: 'delete' })}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <UnitDialog unit={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => change.mutate(confirm)}
        loading={change.isPending}
        tone={confirm?.action === 'delete' ? 'danger' : 'primary'}
        title={confirm?.action === 'delete' ? `Delete ${confirm?.unit.name}?` : `Retire ${confirm?.unit.name}?`}
        description={
          confirm?.action === 'delete'
            ? 'Nothing belongs to this record group, so it can be removed completely.'
            : `It will no longer be offered for new records and projects. ${
                confirm && used(confirm.unit) ? `The ${usage(confirm.unit)} in it keep it until moved.` : ''
              } You can bring it back into use later.`
        }
        confirmLabel={confirm?.action === 'delete' ? 'Delete' : 'Retire'}
      />
    </div>
  );
}
