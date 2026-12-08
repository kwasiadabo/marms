/**
 * Explicit state machines for safeguarding the records.
 *
 * - missingWorkflow: an entry in the missing and misplaced register is open until the record is found (or put back in
 *   its place), with a note of how; only the Senior Archivist can write a record off as lost. Either can be reopened
 *   with a reason.
 * - stocktakeWorkflow: a stocktake is in progress until it is completed (every record checked) or cancelled.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { MISSING_STATUSES, STOCKTAKE_STATUSES } from '../database/models/safeguarding.js';

export const missingWorkflow = defineMachine({
  name: 'missing record',
  states: MISSING_STATUSES,
  transitions: {
    found: { from: ['open'], to: 'found', perm: 'stock.audit', noteRequired: true },
    write_off: { from: ['open'], to: 'written_off', perm: 'items.withdraw', noteRequired: true },
    reopen: { from: ['found', 'written_off'], to: 'open', perm: 'stock.audit', noteRequired: true },
  },
});

export const stocktakeWorkflow = defineMachine({
  name: 'stocktake',
  states: STOCKTAKE_STATUSES,
  transitions: {
    complete: { from: ['in_progress'], to: 'completed', perm: 'stock.audit' },
    cancel: { from: ['in_progress'], to: 'cancelled', perm: 'stock.audit', noteRequired: true },
  },
});
