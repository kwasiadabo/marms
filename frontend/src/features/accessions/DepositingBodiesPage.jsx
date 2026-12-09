/**
 * The depositing bodies: the councils, the Asantehene's offices, families and others who transfer or give records to
 * the archives, with their contact and the record group their records usually go into. They are not users of the
 * system; staff record their accessions for them. A body no longer depositing is retired, not deleted.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, Landmark, Pencil, Plus } from 'lucide-react';
import { useApi, useApiMutation, post, patch } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageLoader,
  Select,
  Textarea,
} from '../../components/ui/index.js';
import { UnitSelect } from '../units/UnitSelect.jsx';
import { BODY_KINDS } from './labels.js';

const EMPTY = {
  name: '',
  kind: 'council',
  unitId: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
};

/**
 * Adds or changes a depositing body.
 *
 * @param {object} props
 * @param {object|null} props.body The body, an empty object for a new one, or null when closed.
 * @param {() => void} props.onClose
 * @param {(body: object) => void} [props.onSaved] Called with the saved body.
 * @returns {JSX.Element}
 */
export function BodyDialog({ body, onClose, onSaved }) {
  const editing = Boolean(body?.id);
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [openedFor, setOpenedFor] = useState(null);
  if (body !== openedFor) {
    setOpenedFor(body);
    setV(body ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, body[k] ?? EMPTY[k]])) : EMPTY);
    setErrors({});
  }
  const save = useApiMutation(
    () => (editing ? patch(`/accessions/bodies/${body.id}`, v) : post('/accessions/bodies', v)),
    {
      success: (r) => `${r.data.name} ${editing ? 'saved' : 'added'}`,
      invalidate: ['depositing-bodies'],
      onSuccess: (r) => {
        onSaved?.(r.data);
        onClose();
      },
      onError: (err) => setErrors(fieldErrors(err)),
    },
  );
  const bind = (k) => ({ value: v[k], onChange: (e) => setV({ ...v, [k]: e.target.value }) });
  return (
    <Dialog
      open={Boolean(body)}
      onClose={onClose}
      size="lg"
      title={editing ? body.name : 'Add a depositing body'}
      description="A council, office, family or person who transfers or gives records to the archives."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={v.name.trim().length < 2} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name} className="sm:col-span-2">
          <Input {...bind('name')} maxLength={255} autoFocus />
        </Field>
        <Field label="Kind" error={errors.kind}>
          <Select {...bind('kind')}>
            {Object.entries(BODY_KINDS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Usual record group" help="Offered first when its records are arranged" error={errors.unitId}>
          <UnitSelect {...bind('unitId')} />
        </Field>
        <Field label="Contact person" error={errors.contactPerson}>
          <Input {...bind('contactPerson')} maxLength={200} />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <Input {...bind('phone')} maxLength={40} inputMode="tel" />
        </Field>
        <Field label="Email" error={errors.email}>
          <Input {...bind('email')} maxLength={320} type="email" />
        </Field>
        <Field label="Address" error={errors.address}>
          <Input {...bind('address')} maxLength={500} />
        </Field>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2">
          <Textarea {...bind('notes')} rows={2} maxLength={2000} />
        </Field>
      </div>
    </Dialog>
  );
}

/**
 * Renders the list.
 *
 * @returns {JSX.Element}
 */
export default function DepositingBodiesPage() {
  const { can } = useCan();
  const editable = can('accessions.create');
  const [editing, setEditing] = useState(null);
  const { data, isLoading, error, refetch } = useApi(['depositing-bodies', 'all'], '/accessions/bodies', {
    all: 'true',
  });
  const retire = useApiMutation((b) => patch(`/accessions/bodies/${b.id}`, { active: !b.active }), {
    success: (r) => `${r.data.name} ${r.data.active ? 'restored' : 'retired'}`,
    invalidate: ['depositing-bodies'],
  });
  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const list = data.data;
  return (
    <div className="max-w-5xl">
      <PageHeader
        breadcrumbs={[{ label: 'Accessions', to: '/staff/accessions' }, { label: 'Depositing bodies' }]}
        title="Depositing bodies"
        description="Who transfers or gives records to the archives. Staff record their accessions for them."
        actions={
          editable && (
            <Button icon={Plus} onClick={() => setEditing({})}>
              Add a depositing body
            </Button>
          )
        }
      />
      <Card>
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {b.name} {!b.active && <Badge>Retired</Badge>}
                  </p>
                  <p className="text-xs text-ink-soft">
                    {[BODY_KINDS[b.kind], b.unit && `${b.unit.code} ${b.unit.name}`, b.contactPerson, b.phone]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Link
                  className="text-xs font-semibold text-brand-700 hover:underline"
                  to={`/staff/accessions?depositingBodyId=${b.id}&status=all`}
                >
                  {b.accessionCount} accession{b.accessionCount === 1 ? '' : 's'}
                </Link>
                {editable && (
                  <span className="flex gap-1">
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(b)}>
                      Change
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={b.active ? Archive : ArchiveRestore}
                      onClick={() => retire.mutate(b)}
                    >
                      {b.active ? 'Retire' : 'Restore'}
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Landmark} title="No depositing bodies yet" />
        )}
      </Card>
      <BodyDialog body={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
