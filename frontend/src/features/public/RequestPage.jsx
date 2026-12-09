/**
 * Form for a signed-in member to book a reading-room visit, ask for a copy or scan, or send an enquiry. The item the
 * member came from is filled in; more items can be added with a small search. The form explains the reading room's
 * opening hours, how much notice is needed and the copying conditions set by the library.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, CalendarDays, Copy, MessageCircleQuestion, Plus, Search, X } from 'lucide-react';
import { api, fieldErrors } from '../../lib/api.js';
import { useApiMutation, post } from '../../lib/query.js';
import { useAuth } from '../../store/auth.js';
import { useInstitution } from '../../store/institution.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { Alert, Button, Card, CardBody, Field, Input, Select, Textarea } from '../../components/ui/index.js';
import { ITEM_TYPES, REQUEST_TYPES } from '../items/labels.js';
import { BINDING, cedis } from '../searchroom/labels.js';

const TYPE_ICONS = {
  visit: CalendarDays,
  copy: Copy,
  certification: BadgeCheck,
  research: Search,
  enquiry: MessageCircleQuestion,
};
const BINDING_FEE = { none: null, comb_small: 'bindingCombSmall', comb_large: 'bindingCombLarge', full: 'bindingFull' };

/**
 * The price of a copy or certified copy from the fees list, as the server will work it out on approval.
 *
 * @param {string} type "copy" or "certification".
 * @param {object} f The form values.
 * @param {object|null} fees The fees list.
 * @returns {number|null}
 */
function estimate(type, f, fees) {
  if (!fees || !['copy', 'certification'].includes(type)) return null;
  const pages = Number(f.pagesA4 || 0) * fees.copyA4 + Number(f.pagesA3 || 0) * fees.copyA3;
  if (type === 'certification') return pages + fees.authentication;
  return pages + (BINDING_FEE[f.binding] ? fees[BINDING_FEE[f.binding]] : 0);
}

/**
 * The items chosen for a request, with a search to add more.
 *
 * @param {object} props
 * @param {object[]} props.items Chosen items.
 * @param {(items: object[]) => void} props.onChange Called with the new list.
 * @param {number} props.max Most items allowed.
 * @param {boolean} [props.copiesOnly] Only offer items that allow copies.
 * @returns {JSX.Element}
 */
function ItemPicker({ items, onChange, max, copiesOnly = false }) {
  const [q, setQ] = useState('');
  const term = useDebounce(q, 300);
  const results = useQuery({
    queryKey: ['picker', term],
    queryFn: () => api.get('/public/items', { params: { q: term, pageSize: 6 } }).then((r) => r.data.data),
    enabled: term.trim().length >= 2,
  });
  const chosen = new Set(items.map((i) => i.id));
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{i.title}</span>
              <span className="text-xs text-ink-soft">
                {i.referenceCode} · {ITEM_TYPES[i.itemType]}
              </span>
            </span>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove ${i.title}`}
              onClick={() => onChange(items.filter((x) => x.id !== i.id))}
            >
              <X className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ul>
      {items.length < max && (
        <div>
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={items.length ? 'Find another record to add' : 'Find a record to add'}
            aria-label="Find a record to add"
          />
          {results.data && (
            <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
              {results.data
                .filter((r) => !chosen.has(r.id))
                .map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-canvas"
                      onClick={() => {
                        onChange([...items, r]);
                        setQ('');
                      }}
                    >
                      <Plus className="h-4 w-4 shrink-0 text-brand-700" />
                      <span className="min-w-0 flex-1 truncate">{r.title}</span>
                      <span className="text-xs text-ink-soft">{r.referenceCode}</span>
                    </button>
                  </li>
                ))}
              {results.data.length === 0 && <li className="px-3 py-2 text-sm text-ink-soft">No records found.</li>}
            </ul>
          )}
          {copiesOnly && (
            <p className="mt-1 text-xs text-ink-soft">Some items cannot be copied; you will be told if so.</p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Renders the request form.
 *
 * @returns {JSX.Element}
 */
export default function RequestPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const type = Object.keys(REQUEST_TYPES).includes(search.get('type')) ? search.get('type') : 'visit';
  const startItem = search.get('item');
  const user = useAuth((s) => s.user);
  const inst = useInstitution();
  const [items, setItems] = useState([]);
  const [f, setF] = useState({
    preferredDate: '',
    preferredTime: 'any',
    purpose: '',
    message: '',
    copyDetails: '',
    copyFormat: 'pdf',
    subject: '',
    pagesA4: '',
    pagesA3: '',
    binding: 'none',
  });
  const [errors, setErrors] = useState({});
  useEffect(() => {
    document.title = `${REQUEST_TYPES[type]} · ${inst.name}`;
  }, [type, inst.name]);
  useEffect(() => {
    if (!startItem) return;
    api
      .get(`/public/items/${startItem}`)
      .then((r) => setItems((cur) => (cur.some((i) => i.id === r.data.data.id) ? cur : [r.data.data, ...cur])))
      .catch(() => {});
  }, [startItem]);
  const earliest = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + inst.minNoticeDays);
    return d.toISOString().slice(0, 10);
  }, [inst.minNoticeDays]);
  const submit = useApiMutation((body) => post('/requests', body), {
    success: (r) => `Request ${r.data.referenceNumber} sent`,
    invalidate: ['my-requests'],
    onSuccess: (r) => navigate(`/my/requests/${r.data.id}`),
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const canMake = user?.permissions?.includes('requests.make');

  /**
   * Builds the request body for the chosen type.
   *
   * @returns {object}
   */
  const body = () => {
    const itemIds = items.map((i) => i.id);
    if (type === 'visit')
      return {
        type,
        itemIds,
        preferredDate: f.preferredDate,
        preferredTime: f.preferredTime,
        purpose: f.purpose,
        message: f.message || null,
      };
    const pages = { pagesA4: Number(f.pagesA4 || 0), pagesA3: Number(f.pagesA3 || 0) };
    if (type === 'copy')
      return {
        type,
        itemIds,
        copyDetails: f.copyDetails,
        copyFormat: f.copyFormat,
        ...pages,
        binding: f.binding,
        purpose: f.purpose,
        message: f.message || null,
      };
    if (type === 'certification')
      return { type, itemIds, copyDetails: f.copyDetails, ...pages, purpose: f.purpose, message: f.message || null };
    if (type === 'research') return { type, itemIds, subject: f.subject, message: f.message, purpose: f.purpose };
    return { type, itemIds, subject: f.subject, message: f.message };
  };
  const free = type === 'enquiry' || type === 'research';
  const ready =
    type === 'enquiry'
      ? f.subject.trim().length >= 3 && f.message.trim().length >= 3
      : type === 'research'
        ? f.subject.trim().length >= 3 && f.message.trim().length >= 10 && f.purpose.trim().length >= 3
        : items.length > 0 &&
          f.purpose.trim().length >= 3 &&
          (type === 'visit' ? Boolean(f.preferredDate) : f.copyDetails.trim().length >= 3);
  const price = estimate(type, f, inst.fees);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <p className="label-eyebrow">Make a request</p>
      <h1 className="mt-1 text-3xl font-extrabold">{REQUEST_TYPES[type]}</h1>
      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5" role="tablist" aria-label="Kind of request">
        {Object.entries(REQUEST_TYPES).map(([t, label]) => {
          const Icon = TYPE_ICONS[t];
          return (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === type}
              onClick={() => setSearch({ type: t, ...(startItem ? { item: startItem } : {}) }, { replace: true })}
              className={`flex flex-col items-center gap-1 rounded-lg border p-3 text-sm font-semibold ${t === type ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line hover:bg-canvas'}`}
            >
              <Icon className="h-5 w-5" aria-hidden />
              {label}
            </button>
          );
        })}
      </div>

      {!canMake && (
        <Alert tone="info" className="mt-6" title="Staff accounts cannot make requests">
          Requests are made by searchers with their own archive account.
        </Alert>
      )}

      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          submit.mutate(body());
        }}
      >
        <Card>
          <CardBody className="space-y-5">
            {type === 'visit' && inst.openingHours && (
              <Alert tone="brand">
                The search room is open {inst.openingHours}. Book at least {inst.minNoticeDays} day
                {inst.minNoticeDays === 1 ? '' : 's'} ahead so the records can be fetched; staff will confirm the time.
              </Alert>
            )}
            {type === 'copy' && inst.copiesNotice && <Alert tone="brand">{inst.copiesNotice}</Alert>}
            {type === 'certification' && (
              <Alert tone="brand">
                Certified copies are authenticated by the Archivist
                {inst.fees ? ` for ${cedis(inst.fees.authentication)} plus copying` : ''}. You pay at the Cashier once
                the request is approved.
              </Alert>
            )}
            {type === 'research' && (
              <Alert tone="brand">
                If you cannot come to Kumasi, the archive staff can search the records for you. The Archivist will send
                you a quote first; the work starts once you have paid it.
              </Alert>
            )}

            {!free ? (
              <Field
                label={type === 'visit' ? 'Records you want to see' : 'Records to copy'}
                required
                help={type === 'visit' ? `Up to ${inst.maxItemsPerVisit} records per visit` : undefined}
                error={errors.itemIds}
              >
                <ItemPicker
                  items={items}
                  onChange={setItems}
                  max={type === 'visit' ? inst.maxItemsPerVisit : 20}
                  copiesOnly={type === 'copy'}
                />
              </Field>
            ) : (
              <>
                <Field label="Subject" required error={errors.subject}>
                  <Input value={f.subject} onChange={set('subject')} maxLength={255} />
                </Field>
                {(items.length > 0 || type === 'research') && (
                  <Field label={type === 'research' ? 'Records you already know of' : 'About'}>
                    <ItemPicker items={items} onChange={setItems} max={type === 'research' ? 20 : 5} />
                  </Field>
                )}
              </>
            )}

            {type === 'visit' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Preferred day" required error={errors.preferredDate}>
                  <Input type="date" min={earliest} value={f.preferredDate} onChange={set('preferredDate')} />
                </Field>
                <Field label="Time of day">
                  <Select value={f.preferredTime} onChange={set('preferredTime')}>
                    <option value="any">Any time</option>
                    <option value="morning">Morning</option>
                    <option value="afternoon">Afternoon</option>
                  </Select>
                </Field>
              </div>
            )}

            {(type === 'copy' || type === 'certification') && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="A4 pages" error={errors.pagesA4}>
                  <Input type="number" min="0" value={f.pagesA4} onChange={set('pagesA4')} />
                </Field>
                <Field label="A3 pages" error={errors.pagesA3}>
                  <Input type="number" min="0" value={f.pagesA3} onChange={set('pagesA3')} />
                </Field>
                {type === 'copy' && (
                  <Field label="Binding">
                    <Select value={f.binding} onChange={set('binding')}>
                      {Object.entries(BINDING).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
            )}

            {(type === 'copy' || type === 'certification') && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_160px]">
                <Field
                  label="Which pages or parts"
                  required
                  help="For example pages 10–24, or the photographs only"
                  error={errors.copyDetails}
                >
                  <Input value={f.copyDetails} onChange={set('copyDetails')} maxLength={1000} />
                </Field>
                {type === 'copy' && (
                  <Field label="Format">
                    <Select value={f.copyFormat} onChange={set('copyFormat')}>
                      <option value="pdf">PDF</option>
                      <option value="jpeg">Images (JPEG)</option>
                    </Select>
                  </Field>
                )}
              </div>
            )}

            {price !== null && (Number(f.pagesA4) > 0 || Number(f.pagesA3) > 0 || type === 'certification') && (
              <p className="rounded-lg bg-canvas px-4 py-3 text-sm">
                Estimated cost <span className="font-bold">{cedis(price)}</span>. The Archivist confirms the price when
                approving; pay at the Cashier in cash or by Mobile Money.
              </p>
            )}

            {type !== 'enquiry' && (
              <Field
                label="What is it for?"
                required
                help="A sentence about your research or use"
                error={errors.purpose}
              >
                <Input value={f.purpose} onChange={set('purpose')} maxLength={1000} />
              </Field>
            )}

            <Field
              label={
                type === 'enquiry'
                  ? 'Your question'
                  : type === 'research'
                    ? 'What should we look for?'
                    : 'Anything else we should know'
              }
              required={free}
              error={errors.message}
            >
              <Textarea rows={5} value={f.message} onChange={set('message')} maxLength={4000} />
            </Field>
          </CardBody>
        </Card>
        <div className="mt-4 flex items-center justify-between gap-3">
          <Link to="/my" className="text-sm font-semibold text-brand-700 hover:underline">
            My requests
          </Link>
          <Button type="submit" loading={submit.isPending} disabled={!ready || !canMake}>
            Send request
          </Button>
        </div>
      </form>
    </div>
  );
}
