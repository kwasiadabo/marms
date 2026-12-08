/**
 * The workflow of a request from the public as one table. Each request type follows its own path:
 *
 *   visit:          submitted ─▶ approved ─▶ completed
 *   copy:           submitted ─▶ approved (with its price) ─▶ completed (when the copy is delivered, once paid)
 *   certification:  submitted ─▶ approved (with its price) ─▶ completed (when the certified copy is delivered, once paid)
 *   research:       submitted ─▶ approved (with a quote) ─▶ completed (when the results are delivered, once paid)
 *   enquiry:        submitted ─▶ completed (when it is answered)
 *
 * and any open request (submitted or approved) can be declined by staff or cancelled by the member who made it.
 * `types` limits a step to the request types it applies to.
 *
 * Each item on a visit has its own small path, kept in timestamps: waiting ─▶ out (issued at the desk) ─▶ returned.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { REQUEST_STATUSES } from '../database/models/library.js';

export const requestWorkflow = defineMachine({
  name: 'request',
  states: REQUEST_STATUSES,
  transitions: {
    approve: {
      from: ['submitted'],
      to: 'approved',
      types: ['visit', 'copy', 'certification', 'research'],
      staff: true,
    },
    decline: { from: ['submitted', 'approved'], to: 'declined', staff: true },
    cancel: { from: ['submitted', 'approved'], to: 'cancelled', requester: true },
    complete: { from: ['approved'], to: 'completed', types: ['visit'], staff: true },
    answer: { from: ['submitted'], to: 'completed', types: ['enquiry'], staff: true },
    deliver: { from: ['approved'], to: 'completed', types: ['copy', 'certification', 'research'], staff: true },
  },
});

/**
 * Tells whether a step applies to a request in its current status and of its type.
 *
 * @param {{ status: string, type: string }} r The request.
 * @param {string} action The step.
 * @returns {boolean}
 */
export function requestCan(r, action) {
  const def = requestWorkflow.transitions[action];
  return requestWorkflow.can(r.status, action) && (!def.types || def.types.includes(r.type));
}

/**
 * Tells whether a request is still open: it can still be cancelled, declined or discussed.
 *
 * @param {{ status: string }} r The request.
 * @returns {boolean}
 */
export const isOpen = (r) => requestWorkflow.can(r.status, 'cancel');

export const visitItemWorkflow = defineMachine({
  name: 'record on this visit',
  states: ['waiting', 'out', 'returned'],
  transitions: {
    issue: { from: ['waiting'], to: 'out' },
    return: { from: ['out'], to: 'returned' },
  },
});

/**
 * Reads where an item on a visit is from its row.
 *
 * @param {{ issuedAt?: Date|null, returnedAt?: Date|null }} ri The request item.
 * @returns {'waiting'|'out'|'returned'}
 */
export function visitItemState(ri) {
  if (ri.returnedAt) return 'returned';
  if (ri.issuedAt) return 'out';
  return 'waiting';
}
