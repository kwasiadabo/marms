/**
 * Dialog in which the Cashier records a payment received in cash or by Mobile Money. For a ticket, pass or request
 * the payer and amount are fixed by what is being paid for; for anything else the Cashier enters them. A MoMo
 * payment needs the network and the transaction ID from the confirmation message.
 *
 * @author Kwasi Adabo Boakye
 */

import { useState } from 'react';
import { Banknote, Smartphone } from 'lucide-react';
import { fieldErrors } from '../../lib/api.js';
import { useApiMutation, post } from '../../lib/query.js';
import { Button, Dialog, Field, Input, Select, Textarea } from '../../components/ui/index.js';
import { MOMO_NETWORKS, PAYMENT_PURPOSES, cedis } from '../searchroom/labels.js';

const EMPTY = {
  method: 'cash',
  momoNetwork: 'mtn',
  momoNumber: '',
  momoReference: '',
  payerName: '',
  purpose: 'other',
  description: '',
  amount: '',
  notes: '',
};

/**
 * @param {object} props
 * @param {{ refType?: 'ticket'|'request', refId?: string, title: string, payer?: string, amount?: number }|null}
 *   props.target What is being paid for (null when closed). Without `refType`, a free-standing payment.
 * @param {() => void} props.onClose
 * @param {(payment: object) => void} props.onPaid Called with the payment once recorded.
 * @returns {JSX.Element}
 */
export function PaymentDialog({ target, onClose, onPaid }) {
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [openedFor, setOpenedFor] = useState(null);
  if (target !== openedFor) {
    setOpenedFor(target);
    setV({ ...EMPTY, amount: target?.amount ?? '' });
    setErrors({});
  }
  const fixed = Boolean(target?.refType);
  const pay = useApiMutation((body) => post('/payments', body), {
    success: (r) => `Received ${cedis(r.data.amount)}: receipt ${r.data.receiptNumber}`,
    invalidate: ['payments-due', 'takings', 'searcher', 'desk', 'request'],
    onSuccess: (r) => onPaid(r.data),
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const bind = (k) => ({
    value: v[k],
    onChange: (e) => setV({ ...v, [k]: e.target.value }),
    invalid: Boolean(errors[k]),
  });
  const body = () => ({
    ...(fixed
      ? { refType: target.refType, refId: target.refId }
      : { payerName: v.payerName, purpose: v.purpose, description: v.description || undefined }),
    amount: Number(v.amount),
    method: v.method,
    ...(v.method === 'momo'
      ? { momoNetwork: v.momoNetwork, momoNumber: v.momoNumber || undefined, momoReference: v.momoReference }
      : {}),
    notes: v.notes || undefined,
  });
  const ready =
    Number(v.amount) > 0 &&
    (fixed || v.payerName.trim()) &&
    (v.method === 'cash' || v.momoReference.trim().length >= 3);
  return (
    <Dialog
      open={Boolean(target)}
      onClose={onClose}
      title="Receive a payment"
      description={target?.title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pay.isPending} disabled={!ready} onClick={() => pay.mutate(body())}>
            Record payment{Number(v.amount) > 0 ? ` of ${cedis(v.amount)}` : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {fixed ? (
          <div className="flex items-center justify-between rounded-lg bg-canvas px-4 py-3 text-sm">
            <span>{target.payer}</span>
            <span className="text-lg font-extrabold">{cedis(target.amount)}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Payer" required error={errors.payerName}>
              <Input {...bind('payerName')} maxLength={255} autoFocus />
            </Field>
            <Field label="For" error={errors.purpose}>
              <Select {...bind('purpose')}>
                {Object.entries(PAYMENT_PURPOSES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Description" className="sm:col-span-2" error={errors.description}>
              <Input {...bind('description')} maxLength={1000} />
            </Field>
            <Field label="Amount (GH¢)" required error={errors.amount}>
              <Input {...bind('amount')} type="number" min="0.01" step="0.01" />
            </Field>
          </div>
        )}
        {fixed && errors.amount && <p className="text-sm text-red-700">{errors.amount}</p>}

        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How it was paid">
          {[
            ['cash', 'Cash', Banknote],
            ['momo', 'Mobile Money', Smartphone],
          ].map(([k, label, Icon]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={v.method === k}
              onClick={() => setV({ ...v, method: k })}
              className={`flex items-center justify-center gap-2 rounded-lg border p-3 text-sm font-semibold ${v.method === k ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line hover:bg-canvas'}`}
            >
              <Icon className="h-5 w-5" aria-hidden />
              {label}
            </button>
          ))}
        </div>

        {v.method === 'momo' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Network" required error={errors.momoNetwork}>
              <Select {...bind('momoNetwork')}>
                {Object.entries(MOMO_NETWORKS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Payer's number" error={errors.momoNumber}>
              <Input {...bind('momoNumber')} type="tel" maxLength={30} placeholder="024 000 0000" />
            </Field>
            <Field
              label="Transaction ID"
              required
              className="sm:col-span-2"
              error={errors.momoReference}
              help="From the MoMo confirmation message. Check that the money has arrived before recording it."
            >
              <Input {...bind('momoReference')} maxLength={80} className="font-mono" />
            </Field>
          </div>
        )}
        <Field label="Note" error={errors.notes}>
          <Textarea {...bind('notes')} rows={2} maxLength={4000} />
        </Field>
      </div>
    </Dialog>
  );
}
