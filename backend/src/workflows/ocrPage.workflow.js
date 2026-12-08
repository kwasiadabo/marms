/**
 * The review of one page of OCR text, as a table, and the fields each review state implies.
 *
 *   pending ─▶ corrected ─▶ approved
 *      └───────────────────▲   └─▶ corrected (edited again without approving: it leaves search until approved)
 *
 * A page's text is searchable exactly when it is approved, so `approvedForSearch` is derived from the state rather
 * than set separately. `needsReview` starts as the low-confidence flag when the page is read and afterwards says
 * whether a person still has to approve it.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { OCR_REVIEW_STATUSES } from '../database/models/digitisation.js';

export const ocrPageWorkflow = defineMachine({
  name: 'OCR page',
  states: OCR_REVIEW_STATUSES,
  transitions: {
    correct: { from: ['pending', 'corrected', 'approved'], to: 'corrected' },
    correct_and_approve: { from: ['pending', 'corrected', 'approved'], to: 'approved' },
    approve: { from: ['pending', 'corrected'], to: 'approved' },
  },
});

/**
 * The fields a page takes on when it enters a review state.
 *
 * @param {string} state The new review state.
 * @returns {{ reviewStatus: string, approvedForSearch: boolean, needsReview: boolean }}
 */
export function ocrPageFields(state) {
  return { reviewStatus: state, approvedForSearch: state === 'approved', needsReview: state !== 'approved' };
}
