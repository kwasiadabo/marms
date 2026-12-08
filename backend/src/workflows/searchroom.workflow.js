/**
 * The search room's workflows as explicit tables.
 *
 * Searcher:   pending ─▶ approved / rejected;  approved ⇄ suspended;  rejected ─▶ pending (applies again)
 * Ticket:     awaiting_payment ─▶ active (paid) / cancelled;  active ─▶ cancelled;  expiry is read from validUntil
 * Production: requested ─▶ approved (open record) or awaiting_approval (restricted record) ─▶ approved / refused;
 *             approved ─▶ issued ─▶ returned;  requested / awaiting_approval / approved ─▶ cancelled
 * Payment:    recorded ─▶ voided (with a reason); kept forever
 *
 * Person steps carry the permission they need. System steps are taken by the application.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { SEARCHER_STATUSES, TICKET_STATUSES, PRODUCTION_STATUSES } from '../database/models/searchroom.js';

export const searcherWorkflow = defineMachine({
  name: 'searcher',
  states: SEARCHER_STATUSES,
  transitions: {
    approve: { from: ['pending'], to: 'approved', perm: 'searchers.approve' },
    reject: { from: ['pending'], to: 'rejected', perm: 'searchers.approve', noteRequired: true },
    suspend: { from: ['approved'], to: 'suspended', perm: 'searchers.approve', noteRequired: true },
    reinstate: { from: ['suspended'], to: 'approved', perm: 'searchers.approve' },
    reapply: { from: ['rejected'], to: 'pending', system: true },
  },
});

export const ticketWorkflow = defineMachine({
  name: 'ticket',
  states: TICKET_STATUSES,
  transitions: {
    paid: { from: ['awaiting_payment'], to: 'active', system: true },
    payment_voided: { from: ['active'], to: 'awaiting_payment', system: true },
    cancel: { from: ['awaiting_payment', 'active'], to: 'cancelled', perm: 'searchers.approve' },
  },
});

export const productionWorkflow = defineMachine({
  name: 'production',
  states: PRODUCTION_STATUSES,
  transitions: {
    clear: { from: ['requested'], to: 'approved', system: true },
    needs_approval: { from: ['requested'], to: 'awaiting_approval', system: true },
    approve: { from: ['awaiting_approval'], to: 'approved', perm: 'access.approve' },
    refuse: { from: ['awaiting_approval'], to: 'refused', perm: 'access.approve', noteRequired: true },
    issue: { from: ['approved'], to: 'issued', perm: 'searchroom.desk' },
    return: { from: ['issued'], to: 'returned', perm: 'searchroom.desk' },
    // The record could not be found in the repository: the request is cancelled and the record is reported missing.
    not_found: { from: ['approved'], to: 'cancelled', perm: 'searchroom.desk' },
    cancel: { from: ['requested', 'awaiting_approval', 'approved'], to: 'cancelled' },
  },
});

export const paymentWorkflow = defineMachine({
  name: 'payment',
  states: ['recorded', 'voided'],
  transitions: { void: { from: ['recorded'], to: 'voided', perm: 'payments.void', noteRequired: true } },
});

/**
 * Reads a payment's state from its row.
 *
 * @param {{ voidedAt?: Date|null }} p The payment.
 * @returns {'recorded'|'voided'}
 */
export const paymentState = (p) => (p.voidedAt ? 'voided' : 'recorded');

/**
 * Tells whether a ticket or pass can be used on a day: active, and the day within its dates.
 *
 * @param {{ status: string, validFrom?: string|null, validUntil?: string|null }} t The ticket.
 * @param {string} day The day, as YYYY-MM-DD.
 * @returns {boolean}
 */
export const ticketValidOn = (t, day) =>
  t.status === 'active' && (!t.validFrom || t.validFrom <= day) && (!t.validUntil || t.validUntil >= day);
