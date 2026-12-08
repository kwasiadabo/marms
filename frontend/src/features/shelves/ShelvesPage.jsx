/**
 * Shelves page: the list of places in the stacks that items can be put on, grouped by area. Staff who manage shelves
 * add shelves, rename or regroup them, retire shelves that are no longer used (they disappear from the item form's
 * dropdown but items already on them keep them) and delete shelves nothing has ever been placed on.
 *
 * @author Kwasi Adabo Boakye
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, Library, Pencil, Plus, Trash2 } from 'lucide-react';
import { post, patch, del, useApiMutation } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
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
} from '../../components/ui/index.js';
import { useShelves, groupByArea } from './shelves.js';

const EMPTY = { name: '', area: '', notes: '' };

/**
 * Dialog for adding a shelf or changing one.
 *
 * @param {object} props
 * @param {object|null} props.shelf The shelf being edited, an empty object for a new shelf, or null when closed.
 * @param {string[]} props.areas Existing area names, offered as suggestions.
 * @param {() => void} props.onClose Closes the dialog.
 * @returns {JSX.Element}
 */
function ShelfDialog({ shelf, areas, onClose }) {
  const editing = Boolean(shelf?.id);
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [openedFor, setOpenedFor] = useState(null);
  // Reset the form each time the dialog opens for a different shelf.
  if (shelf !== openedFor) {
    setOpenedFor(shelf);
    setValues(shelf ? { name: shelf.name ?? '', area: shelf.area ?? '', notes: shelf.notes ?? '' } : EMPTY);
    setErrors({});
  }
  const save = useApiMutation((body) => (editing ? patch(`/shelves/${shelf.id}`, body) : post('/shelves', body)), {
    success: (r) => (editing ? `${r.data.name} saved` : `${r.data.name} added`),
    invalidate: ['shelves', 'items'],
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
      open={Boolean(shelf)}
      onClose={onClose}
      title={editing ? 'Change location' : 'Add a location'}
      description={
        editing
          ? 'Renaming a location changes it on every record placed on it.'
          : 'Staff will choose it from the list when they register or describe a record.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="shelf-form" loading={save.isPending} disabled={!values.name.trim()}>
            {editing ? 'Save' : 'Add location'}
          </Button>
        </>
      }
    >
      <form
        id="shelf-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          save.mutate(values);
        }}
      >
        <Field
          label="Location"
          required
          error={errors.name}
          help="How staff will find it, for example Repository 1, bay A, shelf 2."
        >
          <Input {...bind('name')} maxLength={255} autoFocus />
        </Field>
        <Field label="Area" error={errors.area} help="Room or run of stacks; locations are grouped by it.">
          <Input {...bind('area')} maxLength={120} list="shelf-areas" placeholder="Stack B" />
        </Field>
        <datalist id="shelf-areas">
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <Field label="Notes" error={errors.notes}>
          <Input {...bind('notes')} maxLength={500} placeholder="Optional, for staff" />
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Renders the shelves page.
 *
 * @returns {JSX.Element}
 */
export default function ShelvesPage() {
  const { data, isLoading, error, refetch } = useShelves(true);
  const [q, setQ] = useState('');
  const [showRetired, setShowRetired] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const shelves = useMemo(() => data?.data ?? [], [data]);
  const areas = useMemo(() => [...new Set(shelves.map((s) => s.area).filter(Boolean))].sort(), [shelves]);
  const retiredCount = shelves.filter((s) => !s.active).length;
  const shown = shelves.filter(
    (s) =>
      (showRetired || s.active) &&
      (!q || `${s.name} ${s.area ?? ''} ${s.notes ?? ''}`.toLowerCase().includes(q.toLowerCase())),
  );
  const change = useApiMutation(
    ({ shelf, action }) =>
      action === 'delete'
        ? del(`/shelves/${shelf.id}`)
        : patch(`/shelves/${shelf.id}`, { active: action === 'restore' }),
    {
      success: (_, { shelf, action }) =>
        `${shelf.name} ${action === 'delete' ? 'deleted' : action === 'retire' ? 'retired' : 'back in use'}`,
      invalidate: ['shelves'],
      onSuccess: () => setConfirm(null),
    },
  );

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Locations"
        description="The places records can be shelved. Staff choose from this list when they register or describe a record."
        actions={
          <Button icon={Plus} onClick={() => setEditing({})}>
            Add a location
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <SearchInput value={q} onChange={setQ} placeholder="Find a location or area" />
        {retiredCount > 0 && (
          <Checkbox
            label={`Show retired locations (${retiredCount})`}
            checked={showRetired}
            onChange={(e) => setShowRetired(e.target.checked)}
          />
        )}
      </div>

      {!shelves.length ? (
        <Card>
          <EmptyState
            icon={Library}
            title="No locations yet"
            description="Add the archive's locations so staff can pick one for each record."
            action={
              <Button icon={Plus} onClick={() => setEditing({})}>
                Add a location
              </Button>
            }
          />
        </Card>
      ) : !shown.length ? (
        <Card>
          <EmptyState title="No locations match" description="Try another word, or show retired locations." />
        </Card>
      ) : (
        <div className="space-y-5">
          {groupByArea(shown).map(({ area, shelves: list }) => (
            <Card key={area || '—'}>
              <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
                <h2 className="text-[15px] font-bold">{area || 'No area'}</h2>
                <span className="text-xs text-ink-soft">
                  {list.length} {list.length === 1 ? 'shelf' : 'shelves'}
                </span>
              </div>
              <ul className="divide-y divide-line">
                {list.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        {s.name}
                        {!s.active && (
                          <Badge tone="neutral" className="ml-2 align-middle">
                            Retired
                          </Badge>
                        )}
                      </p>
                      {s.notes && <p className="text-xs text-ink-soft">{s.notes}</p>}
                    </div>
                    <span className="w-24 text-right text-ink-soft">
                      {s.itemCount ? (
                        <Link className="text-brand-700 hover:underline" to={`/staff/items?shelfId=${s.id}`}>
                          {s.itemCount} {s.itemCount === 1 ? 'item' : 'items'}
                        </Link>
                      ) : (
                        'Empty'
                      )}
                    </span>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Pencil}
                        aria-label={`Change ${s.name}`}
                        title="Change"
                        onClick={() => setEditing(s)}
                      />
                      {s.active ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          icon={Archive}
                          aria-label={`Retire ${s.name}`}
                          title="Retire"
                          onClick={() => setConfirm({ shelf: s, action: 'retire' })}
                        />
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          icon={ArchiveRestore}
                          aria-label={`Bring ${s.name} back into use`}
                          title="Bring back into use"
                          onClick={() => change.mutate({ shelf: s, action: 'restore' })}
                        />
                      )}
                      {!s.itemCount && (
                        <Button
                          variant="ghost"
                          size="icon"
                          icon={Trash2}
                          aria-label={`Delete ${s.name}`}
                          title="Delete"
                          onClick={() => setConfirm({ shelf: s, action: 'delete' })}
                        />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      <ShelfDialog shelf={editing} areas={areas} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => change.mutate(confirm)}
        loading={change.isPending}
        tone={confirm?.action === 'delete' ? 'danger' : 'primary'}
        title={confirm?.action === 'delete' ? `Delete ${confirm?.shelf.name}?` : `Retire ${confirm?.shelf.name}?`}
        description={
          confirm?.action === 'delete'
            ? 'No record has been placed on this location, so it can be removed completely.'
            : `It will no longer be offered when describing records. ${
                confirm?.shelf.itemCount
                  ? `The ${confirm.shelf.itemCount} item${confirm.shelf.itemCount === 1 ? '' : 's'} on it keep it until moved.`
                  : ''
              } You can bring it back into use later.`
        }
        confirmLabel={confirm?.action === 'delete' ? 'Delete' : 'Retire'}
      />
    </div>
  );
}
