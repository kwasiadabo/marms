/**
 * User administration list, account creation and bulk provisioning.
 *
 * @author Kwasi Adabo Boakye
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { useQueryParams } from '../../hooks/useQueryParams.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { SearchInput, FilterSelect } from '../../components/search/SearchInput.jsx';
import { Button, StatusBadge, Dialog, Field, Input, Select, Checkbox, Badge } from '../../components/ui/index.js';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog.jsx';
import { relative, humanize } from '../../utils/format.js';

/**
 * Checklist of roles for an account, with each role's description and a mark on sensitive roles.
 *
 * @param {object} props
 * @param {object[]} props.roles Available roles.
 * @param {string[]} props.value Selected role IDs.
 * @param {(ids: string[]) => void} props.onChange Called with the new selection.
 * @returns {JSX.Element}
 */
export function RoleChecklist({ roles, value, onChange }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {roles.map((r) => (
        <Checkbox
          key={r.id}
          label={
            <>
              {r.name}
              {r.isSensitive && (
                <Badge tone="amber" className="ml-1">
                  Sensitive
                </Badge>
              )}
            </>
          }
          description={r.description}
          checked={value.includes(r.id)}
          onChange={(e) => onChange(e.target.checked ? [...value, r.id] : value.filter((x) => x !== r.id))}
        />
      ))}
    </div>
  );
}

/**
 * Lists accounts with their roles, type, status and last sign-in, filterable by status and role.
 * Administrators can create an account: MARMS shows a temporary password once, which the person must change at first
 * sign-in. Deactivated users keep their history so past actions stay attributed.
 *
 * @returns {JSX.Element}
 */
export default function UsersPage() {
  const navigate = useNavigate();
  const [p, set] = useQueryParams({ pageSize: 25, sort: 'fullName', order: 'asc' });
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState(null);
  const [f, setF] = useState({
    email: '',
    fullName: '',
    userType: 'staff',
    roleIds: [],
  });
  const { data, isLoading, error, refetch } = useApi('users', '/users', {
    page: p.page,
    pageSize: p.pageSize,
    sort: p.sort,
    order: p.order,
    q: p.q,
    status: p.status,
    roleId: p.roleId,
  });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get('/roles').then((r) => r.data.data) });
  const create = useApiMutation((b) => post('/users', b), {
    success: 'Account created',
    invalidate: ['users'],
    onSuccess: (r) => {
      setOpen(false);
      setF({ email: '', fullName: '', userType: 'staff', roleIds: [] });
      setIssued({ id: r.data.id, fullName: r.data.fullName, email: r.data.email, password: r.temporaryPassword });
    },
  });
  const columns = useMemo(
    () => [
      {
        id: 'name',
        header: 'Name',
        sortKey: 'fullName',
        cell: ({ row }) => (
          <div>
            <p className="font-semibold">{row.original.fullName}</p>
            <p className="text-xs text-ink-soft">{row.original.email}</p>
          </div>
        ),
      },
      {
        id: 'roles',
        header: 'Roles',
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.roles.map((r) => (
              <Badge key={r.id}>{r.name}</Badge>
            ))}
          </div>
        ),
      },
      { id: 'type', header: 'Type', cell: ({ row }) => humanize(row.original.userType) },
      {
        id: 'status',
        header: 'Status',
        sortKey: 'status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: 'login',
        header: 'Last sign-in',
        sortKey: 'lastLoginAt',
        cell: ({ row }) => relative(row.original.lastLoginAt),
      },
    ],
    [],
  );
  return (
    <div>
      <PageHeader
        title="Users"
        description="Least-privilege accounts. Deactivated users keep their history for audit attribution."
        actions={
          <Button icon={Plus} onClick={() => setOpen(true)}>
            New user
          </Button>
        }
      />
      <DataTable
        id="users"
        columns={columns}
        data={data?.data}
        total={data?.meta.total}
        page={p.page}
        pageSize={p.pageSize}
        sort={p.sort}
        order={p.order}
        onChange={(x) => set(x, { resetPage: !('page' in x) })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        onRowClick={(r) => navigate(`/staff/users/${r.id}`)}
        toolbar={
          <>
            <SearchInput value={p.q} onChange={(q) => set({ q })} placeholder="Name or email" />
            <FilterSelect
              label="Status"
              value={p.status}
              onChange={(v) => set({ status: v })}
              options={['pending', 'active', 'suspended', 'deactivated'].map((s) => ({ value: s, label: humanize(s) }))}
            />
            <FilterSelect
              label="Role"
              value={p.roleId}
              onChange={(v) => set({ roleId: v })}
              options={(roles.data || []).map((r) => ({ value: r.id, label: r.name }))}
            />
          </>
        }
      />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="New user account"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={create.isPending} disabled={!f.email || !f.fullName} onClick={() => create.mutate(f)}>
              Create
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" required>
            <Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
          </Field>
          <Field label="Email" required>
            <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Account type">
            <Select value={f.userType} onChange={(e) => setF({ ...f, userType: e.target.value })}>
              <option value="staff">Staff</option>
              <option value="member">Searcher</option>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <p className="mb-2 text-[13px] font-semibold">Roles</p>
            <RoleChecklist roles={roles.data || []} value={f.roleIds} onChange={(roleIds) => setF({ ...f, roleIds })} />
          </div>
          <p className="text-[13px] text-ink-soft sm:col-span-2">
            MARMS creates a temporary password and shows it to you once. The person must change it when they first sign
            in.
          </p>
        </div>
      </Dialog>
      <TemporaryPasswordDialog
        value={issued}
        onClose={() => {
          const id = issued.id;
          setIssued(null);
          navigate(`/staff/users/${id}`);
        }}
      />
    </div>
  );
}
