/**
 * Page for registering a newly arrived item: what it is, where it came from and where it is shelved. The full
 * description is added afterwards on the item's page.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post, useApiMutation } from '../../lib/query.js';
import { fieldErrors } from '../../lib/api.js';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button } from '../../components/ui/index.js';
import { ItemForm, EMPTY_ITEM, toBody } from './ItemForm.jsx';

/**
 * Renders the registration form and opens the new item once it is registered.
 *
 * @returns {JSX.Element}
 */
export default function RegisterItemPage() {
  const navigate = useNavigate();
  const [values, setValues] = useState(EMPTY_ITEM);
  const [errors, setErrors] = useState({});
  const [createdId, setCreatedId] = useState(null);
  const dirty = JSON.stringify(values) !== JSON.stringify(EMPTY_ITEM);
  const register = useApiMutation((body) => post('/items', body), {
    success: (r) => `Registered as ${r.data.referenceCode}`,
    invalidate: ['items'],
    onSuccess: (r) => setCreatedId(r.data.id),
    onError: (err) => setErrors(fieldErrors(err)),
  });
  // Saved: release the unsaved-changes guard first, then open the new item (navigating in onSuccess would be
  // stopped by the guard, which still sees the filled-in form).
  useUnsavedChanges(dirty && !createdId);
  useEffect(() => {
    if (createdId) navigate(`/staff/items/${createdId}`, { replace: true });
  }, [createdId, navigate]);
  const body = Object.fromEntries(
    Object.entries(toBody(values)).filter(([k, v]) => !(v === '' || (Array.isArray(v) && !v.length)) || k === 'title'),
  );
  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Register an item"
        breadcrumbs={[{ label: 'Items', to: '/staff/items' }, { label: 'Register' }]}
        description="Record what has arrived. It gets a reference number straight away; the full description is added while cataloguing."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          register.mutate(body);
        }}
      >
        <ItemForm values={values} onChange={setValues} errors={errors} registering />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" to="/staff/items">
            Cancel
          </Button>
          <Button type="submit" loading={register.isPending} disabled={!values.title.trim()}>
            Register item
          </Button>
        </div>
      </form>
    </div>
  );
}
