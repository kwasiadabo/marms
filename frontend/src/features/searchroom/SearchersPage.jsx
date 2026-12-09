/**
 * Searchers: everyone who has applied to use the archives, filtered by application status, with a form to register
 * a walk-in searcher at the desk. A walk-in registered by someone who may approve searchers is approved at once;
 * otherwise the application waits for the Archivist like an online one.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { UserPlus, Users } from 'lucide-react';
import { useApi, useApiMutation, post } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
import { useCan } from '../../hooks/useCan.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { SearchInput } from '../../components/search/SearchInput.jsx';
import { DataTable } from '../../components/tables/DataTable.jsx';
import { Button, Dialog, EmptyState, Field, Input, StatusBadge, Tabs } from '../../components/ui/index.js';
import { fmtDate } from '../../utils/format.js';
import { EMPTY_PROFILE, ProfileFields, profileReady } from './SearcherParts.jsx';
import { SEARCHER_CATEGORIES, SEARCHER_STATUS } from './labels.js';

/**
 * Registers a searcher who has come to the desk, with or without an email address.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function WalkInDialog({ open, onClose }) {
  const navigate = useNavigate();
  const { can } = useCan();
  const [values, setValues] = useState({ ...EMPTY_PROFILE, fullName: '', email: '' });
  const [errors, setErrors] = useState({});
  const save = useApiMutation((body) => post('/searchroom/searchers', body), {
    success: (r) => `${r.data.fullName} registered`,
    invalidate: ['searchers'],
    onSuccess: (r) => {
      onClose();
      navigate(`/staff/searchers/${r.data.id}`);
    },
    onError: (err) => setErrors(fieldErrors(err)),
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Register a walk-in searcher"
      description={
        can('searchers.approve')
          ? 'Check the identity document before saving. The searcher is approved at once.'
          : 'Check the identity document before saving. The Archivist approves the application.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="walkin-form"
            loading={save.isPending}
            disabled={!values.fullName.trim() || !profileReady(values)}
          >
            Register
          </Button>
        </>
      }
    >
      <form
        id="walkin-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          save.mutate({ ...values, email: values.email.trim() || undefined });
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" required error={errors.fullName}>
            <Input
              value={values.fullName}
              onChange={(e) => setValues({ ...values, fullName: e.target.value })}
              maxLength={255}
              autoFocus
            />
          </Field>
          <Field label="Email" error={errors.email} help="Optional; lets them sign in and follow their requests">
            <Input
              type="email"
              value={values.email}
              onChange={(e) => setValues({ ...values, email: e.target.value })}
            />
          </Field>
        </div>
        <ProfileFields values={values} onChange={setValues} errors={errors} />
      </form>
    </Dialog>
  );
}

/**
 * Renders the searchers list.
 *
 * @returns {JSX.Element}
 */
export default function SearchersPage() {
  const navigate = useNavigate();
  const { can } = useCan();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const q = params.get('q') || '';
  const page = Number(params.get('page') || 1);
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    setParams(next, { replace: true });
  };
  const { data, isLoading, error, refetch } = useApi('searchers', '/searchroom/searchers', {
    status,
    q,
    page,
    pageSize: 25,
  });
  const columns = [
    {
      id: 'fullName',
      header: 'Name',
      cell: ({ row }) => <span className="font-semibold">{row.original.fullName}</span>,
    },
    {
      id: 'category',
      header: 'Category',
      cell: ({ row }) => SEARCHER_CATEGORIES[row.original.searcherProfile?.category],
    },
    { id: 'phone', header: 'Phone', cell: ({ row }) => row.original.searcherProfile?.phone },
    { id: 'institution', header: 'Institution', cell: ({ row }) => row.original.searcherProfile?.institution || '—' },
    {
      id: 'status',
      header: 'Status',
      cell: ({ row }) => {
        const s = row.original.searcherProfile?.status;
        return <StatusBadge status={s} label={SEARCHER_STATUS[s]} />;
      },
    },
    { id: 'createdAt', header: 'Registered', cell: ({ row }) => fmtDate(row.original.createdAt) },
  ];
  return (
    <div>
      <PageHeader
        title="Searchers"
        description="Everyone registered to consult the archives. The Archivist approves each application."
        actions={
          can('searchers.register') && (
            <Button icon={UserPlus} onClick={() => set({ new: '1' })}>
              Register a walk-in
            </Button>
          )
        }
      />
      <Tabs
        className="mb-4"
        value={status}
        onChange={(v) => set({ status: v, page: '' })}
        tabs={[
          { value: '', label: 'All' },
          { value: 'pending', label: 'Awaiting approval' },
          { value: 'approved', label: 'Approved' },
          { value: 'suspended', label: 'Suspended' },
          { value: 'rejected', label: 'Not approved' },
        ]}
      />
      <DataTable
        id="searchers"
        columns={columns}
        data={data?.data}
        total={data?.meta?.total}
        page={page}
        pageSize={25}
        onChange={(p) => set({ page: p.page ? String(p.page) : '' })}
        loading={isLoading}
        error={error}
        onRetry={refetch}
        onRowClick={(r) => navigate(`/staff/searchers/${r.id}`)}
        toolbar={
          <SearchInput value={q} onChange={(v) => set({ q: v, page: '' })} placeholder="Name, phone or ID number" />
        }
        empty={
          <EmptyState
            icon={Users}
            title="No searchers"
            description="Searchers who apply online or at the desk appear here."
          />
        }
      />
      <WalkInDialog open={params.get('new') === '1'} onClose={() => set({ new: '' })} />
    </div>
  );
}
