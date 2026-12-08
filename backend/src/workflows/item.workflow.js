/**
 * The item workflow as one table: every way an item's stage can change, whether a person takes the step from the
 * item page or the application takes it (saving the catalogue for the first time, or a digitisation batch moving its
 * items on).
 *
 *   registered ─▶ cataloguing ─▶ (digitisation) ─▶ awaiting_approval ─▶ published ─▶ withdrawn
 *
 * Person steps carry the permission they need, whether a note is required, and whether they are locked while the
 * item is in an open digitisation batch. System steps are never offered as buttons.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { ITEM_STATUSES } from '../database/models/library.js';

/**
 * Where finishing digitisation leads: to approval when the catalogue is complete, otherwise back to cataloguing.
 *
 * @param {{ missing: object[] }} ctx The catalogue fields still empty.
 * @returns {string}
 */
const afterDigitisation = ({ missing }) => (missing.length ? 'cataloguing' : 'awaiting_approval');

export const itemWorkflow = defineMachine({
  name: 'item',
  states: ITEM_STATUSES,
  transitions: {
    send_to_digitisation: {
      from: ['registered', 'cataloguing'],
      to: 'digitisation',
      perm: 'items.catalogue',
      batchLocked: true,
    },
    cancel_digitisation: { from: ['digitisation'], to: 'cataloguing', perm: 'items.catalogue', batchLocked: true },
    finish_digitisation: { from: ['digitisation'], to: afterDigitisation, perm: 'files.upload', batchLocked: true },
    submit_for_approval: {
      from: ['registered', 'cataloguing'],
      to: 'awaiting_approval',
      perm: 'items.catalogue',
      batchLocked: true,
    },
    approve: { from: ['awaiting_approval'], to: 'published', perm: 'items.approve' },
    return: { from: ['awaiting_approval'], to: 'cataloguing', perm: 'items.approve', noteRequired: true },
    withdraw: { from: ['published'], to: 'withdrawn', perm: 'items.withdraw', noteRequired: true },
    discard: {
      from: ['registered', 'cataloguing'],
      to: 'withdrawn',
      perm: 'items.catalogue',
      noteRequired: true,
      batchLocked: true,
    },
    reopen: { from: ['withdrawn'], to: 'cataloguing', perm: 'items.catalogue' },

    // Steps the application takes.
    start_cataloguing: { from: ['registered'], to: 'cataloguing', system: true },
    batch_capture: { from: ['registered', 'cataloguing', 'digitisation'], to: 'digitisation', system: true },
    batch_complete: { from: ['digitisation'], to: afterDigitisation, system: true },
    batch_release: { from: ['digitisation'], to: 'cataloguing', system: true },
  },
});

// Actions a person may take, in the order the item page offers them.
export const ITEM_ACTIONS = Object.entries(itemWorkflow.transitions)
  .filter(([, d]) => !d.system)
  .map(([a]) => a);
