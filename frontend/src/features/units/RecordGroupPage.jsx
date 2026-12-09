/**
 * A record group and its classes: the classes in reference order with the number of records in each, links to the
 * records of a class, and (for those who manage record groups) adding, renaming, retiring and deleting classes.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, ArchiveRestore, FileDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { del, patch, post, useApiMutation } from '../../lib/query.js';
import { download, fieldErrors } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageLoader,
  Textarea,
} from '../../components/ui/index.js';
import { useRecordGroup } from './units.js';

const EMPTY = { code: '', title: '', dateRange: '', notes: '' };

/**
 * Dialog for adding a class or changing one.
 *
 * @param {object} props
 * @param {object} props.group The record group.
 * @param {object|null} props.cls The class being changed, an empty object for a new one, or null when closed.
 * @param {() => void} props.onClose Closes the dialog.
 * @returns {JSX.Element}
 */
function ClassDialog({ group, cls, onClose }) {
  const editing = Boolean(cls?.id);
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [openedFor, setOpenedFor] = useState(null);
  if (cls !== openedFor) {
    setOpenedFor(cls);
    setValues(
      cls
        ? { code: cls.code ?? '', title: cls.title ?? '', dateRange: cls.dateRange ?? '', notes: cls.notes ?? '' }
        : EMPTY,
    );
    setErrors({});
  }
  const save = useApiMutation(
    (body) => (editing ? patch(`/units/classes/${cls.id}`, body) : post(`/units/${group.id}/classes`, body)),
    {
      success: editing ? 'Class saved' : 'Class added',
      invalidate: ['units'],
      onSuccess: onClose,
      onError: (err) => setErrors(fieldErrors(err)),
    },
  );
  const bind = (k) => ({
    value: values[k],
    onChange: (e) => setValues({ ...values, [k]: e.target.value }),
    invalid: Boolean(errors[k]),
  });
  return (
    <Dialog
      open={Boolean(cls)}
      onClose={onClose}
      title={editing ? `Change class ${group.code}/${cls.code}` : `Add a class to ${group.code}`}
      description="A class groups records of one kind within the record group. A sub-class has a code such as 2/1."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="class-form"
            loading={save.isPending}
            disabled={!values.code.trim() || !values.title.trim()}
          >
            {editing ? 'Save' : 'Add class'}
          </Button>
        </>
      }
    >
      <form
        id="class-form"
        className="grid grid-cols-1 gap-4 sm:grid-cols-[140px_minmax(0,1fr)]"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            code: values.code.trim(),
            title: values.title.trim(),
            dateRange: values.dateRange.trim() || null,
            notes: values.notes.trim() || null,
          });
        }}
      >
        <Field label="Code" required error={errors.code} help={`${group.code}/…`}>
          <Input {...bind('code')} maxLength={40} placeholder="6" autoFocus className="font-mono" />
        </Field>
        <Field label="Title" required error={errors.title}>
          <Input {...bind('title')} maxLength={500} placeholder="Land and Boundary Disputes" />
        </Field>
        <Field label="Covering dates" error={errors.dateRange} className="sm:col-span-2">
          <Input {...bind('dateRange')} maxLength={60} placeholder="1928-1958" />
        </Field>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2">
          <Textarea {...bind('notes')} rows={2} maxLength={2000} />
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Renders the record group page.
 *
 * @returns {JSX.Element}
 */
export default function RecordGroupPage() {
  const { id } = useParams();
  const { can } = useCan();
  const manage = can('units.manage');
  const { data, isLoading, error, refetch } = useRecordGroup(id);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const change = useApiMutation(
    ({ cls, action }) =>
      action === 'delete'
        ? del(`/units/classes/${cls.id}`)
        : patch(`/units/classes/${cls.id}`, { active: action === 'restore' }),
    {
      success: (_, { action }) =>
        action === 'delete' ? 'Class deleted' : action === 'retire' ? 'Class retired' : 'Class back in use',
      invalidate: ['units'],
      onSuccess: () => setRemoving(null),
    },
  );
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const g = data.data;
  const classList = async () => {
    setDownloading(true);
    try {
      await download(`/units/class-list?unitId=${g.id}`);
    } finally {
      setDownloading(false);
    }
  };
  return (
    <div className="max-w-5xl">
      <PageHeader
        breadcrumbs={[{ label: 'Record groups', to: '/staff/units' }, { label: g.code }]}
        eyebrow={`Record group ${g.code}`}
        title={g.name}
        description={g.description || undefined}
        meta={
          <span className="text-sm text-ink-soft">
            {g.itemCount} record{g.itemCount === 1 ? '' : 's'} · {g.classes.length} class
            {g.classes.length === 1 ? '' : 'es'}
          </span>
        }
        actions={
          <>
            <Button variant="secondary" icon={FileDown} loading={downloading} onClick={classList}>
              Class list
            </Button>
            {manage && (
              <Button icon={Plus} onClick={() => setEditing({})}>
                Add a class
              </Button>
            )}
          </>
        }
      />
      {!g.classes.length ? (
        <Card>
          <EmptyState
            title="No classes yet"
            description="Add the classes of this record group from its class list, such as 1 General Records."
          />
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {g.classes.map((c) => {
              const depth = c.code.split('/').length - 1;
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                  <span
                    className="w-32 shrink-0 font-mono text-xs font-semibold text-accent-700"
                    style={{ paddingLeft: `${depth * 14}px` }}
                  >
                    {c.reference}
                  </span>
                  <div className="min-w-0 flex-1" style={{ paddingLeft: `${depth * 14}px` }}>
                    <p className="font-semibold">
                      {c.title} {!c.active && <Badge tone="neutral">Retired</Badge>}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {[c.dateRange, `${c.itemCount} record${c.itemCount === 1 ? '' : 's'}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {c.itemCount > 0 && (
                      <Button variant="ghost" size="sm" to={`/staff/items?unitId=${g.id}&classId=${c.id}`}>
                        Records
                      </Button>
                    )}
                    {manage && (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          icon={Pencil}
                          aria-label={`Change class ${c.reference}`}
                          title="Change"
                          onClick={() => setEditing(c)}
                        />
                        {c.active ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            icon={Archive}
                            aria-label={`Retire class ${c.reference}`}
                            title="Retire"
                            onClick={() => change.mutate({ cls: c, action: 'retire' })}
                          />
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            icon={ArchiveRestore}
                            aria-label={`Bring class ${c.reference} back into use`}
                            title="Bring back into use"
                            onClick={() => change.mutate({ cls: c, action: 'restore' })}
                          />
                        )}
                        {!c.itemCount && (
                          <Button
                            variant="ghost"
                            size="icon"
                            icon={Trash2}
                            aria-label={`Delete class ${c.reference}`}
                            title="Delete"
                            onClick={() => setRemoving(c)}
                          />
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {g.unclassedCount > 0 && (
        <p className="mt-3 text-sm text-ink-soft">
          {g.unclassedCount} record{g.unclassedCount === 1 ? ' is' : 's are'} not yet placed in a class.{' '}
          <Link className="text-brand-700 hover:underline" to={`/staff/items?unitId=${g.id}`}>
            See the records of this group
          </Link>
        </p>
      )}
      <ClassDialog group={g} cls={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => change.mutate({ cls: removing, action: 'delete' })}
        loading={change.isPending}
        tone="danger"
        title={`Delete class ${removing?.reference}?`}
        description="No record has been placed in this class, so it can be removed completely."
        confirmLabel="Delete"
      />
    </div>
  );
}
