/**
 * The digitisation workflows as tables: projects, batches, and the entries (library items) within a batch.
 *
 * Project:  proposed ─▶ approved ─▶ active ─▶ completed;  cancelled from any open state.
 *           Planning the first batch in an approved project makes it active.
 *
 * Batch:    planned ─▶ in_progress ─▶ processing ─▶ quality_review ─▶ approved ─▶ completed
 *                           ▲                            │
 *                           └──── rework_required ◀──────┘          failed: from capture onwards, or
 *                                                                   with its project when never started
 *
 * Entry:    pending ─▶ captured / skipped ─▶ qa_passed / qa_failed / rework;  qa_failed ─▶ rework when the
 *           batch is sent back, and rework ─▶ captured again.
 *
 * Person steps carry the permission they need ("digitisation.manage" may take any of them). System steps are taken
 * by the application and never offered as buttons.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { PROJECT_STATUSES, BATCH_STATUSES, DIGITISATION_ITEM_STATUSES } from '../database/models/digitisation.js';

export const projectWorkflow = defineMachine({
  name: 'project',
  states: PROJECT_STATUSES,
  transitions: {
    approve: { from: ['proposed'], to: 'approved' },
    activate: { from: ['approved'], to: 'active' },
    complete: { from: ['active'], to: 'completed' },
    cancel: { from: ['proposed', 'approved', 'active'], to: 'cancelled' },
    first_batch_planned: { from: ['approved'], to: 'active', system: true },
  },
});

// The project API takes the status to move to; each maps to one action.
export const PROJECT_ACTION_FOR_STATUS = {
  approved: 'approve',
  active: 'activate',
  completed: 'complete',
  cancelled: 'cancel',
};

export const batchWorkflow = defineMachine({
  name: 'batch',
  states: BATCH_STATUSES,
  transitions: {
    start: { from: ['planned', 'rework_required'], to: 'in_progress', perm: 'digitisation.capture' },
    submit_capture: { from: ['in_progress'], to: 'processing', perm: 'digitisation.capture' },
    processing_complete: { from: ['processing'], to: 'quality_review', perm: 'digitisation.capture' },
    request_rework: { from: ['quality_review'], to: 'rework_required', perm: 'digitisation.qa' },
    approve: { from: ['quality_review'], to: 'approved', perm: 'digitisation.qa' },
    complete: { from: ['approved'], to: 'completed', perm: 'digitisation.manage' },
    fail: {
      from: ['in_progress', 'processing', 'quality_review', 'rework_required'],
      to: 'failed',
      perm: 'digitisation.manage',
    },
    cancelled_with_project: { from: ['planned'], to: 'failed', system: true },
  },
});

// Actions a person may take on a batch, in the order the batch page offers them.
export const BATCH_ACTION_NAMES = Object.entries(batchWorkflow.transitions)
  .filter(([, d]) => !d.system)
  .map(([a]) => a);

const REVIEWABLE = ['captured', 'qa_passed', 'qa_failed', 'rework'];

export const entryWorkflow = defineMachine({
  name: 'batch entry',
  states: DIGITISATION_ITEM_STATUSES,
  transitions: {
    capture: { from: ['pending', 'rework', 'captured', 'skipped'], to: 'captured' },
    skip: { from: ['pending', 'rework', 'captured'], to: 'skipped' },
    review_pass: { from: REVIEWABLE, to: 'qa_passed' },
    review_fail: { from: REVIEWABLE, to: 'qa_failed' },
    review_rework: { from: REVIEWABLE, to: 'rework' },
    sent_back: { from: ['qa_failed'], to: 'rework', system: true },
  },
});

// The review outcome recorded by a reviewer, and the entry action it takes.
export const REVIEW_ACTION = { pass: 'review_pass', fail: 'review_fail', rework: 'review_rework' };
