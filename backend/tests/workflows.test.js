/**
 * Tests for the explicit workflows: the state-machine helper itself, and the rules of the item, project, batch, batch
 * entry, request and account workflows that the services and screens read from.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect } from 'vitest';
import { defineMachine } from '../src/utils/stateMachine.js';
import { itemWorkflow, ITEM_ACTIONS } from '../src/workflows/item.workflow.js';
import {
  projectWorkflow,
  batchWorkflow,
  entryWorkflow,
  BATCH_ACTION_NAMES,
} from '../src/workflows/digitisation.workflow.js';
import {
  requestWorkflow,
  requestCan,
  isOpen,
  visitItemWorkflow,
  visitItemState,
} from '../src/workflows/request.workflow.js';
import { accountWorkflow, inactiveReason } from '../src/workflows/account.workflow.js';
import { scanWorkflow, malwareWorkflow, scanOcrWorkflow, scanQaWorkflow } from '../src/workflows/scan.workflow.js';
import { ocrPageWorkflow, ocrPageFields } from '../src/workflows/ocrPage.workflow.js';
import {
  sessionWorkflow,
  sessionState,
  revocation,
  linkWorkflow,
  linkState,
} from '../src/workflows/session.workflow.js';
import {
  notificationEmailWorkflow,
  notificationReadWorkflow,
  emailTransition,
} from '../src/workflows/notification.workflow.js';

const ALL = [
  itemWorkflow,
  projectWorkflow,
  batchWorkflow,
  entryWorkflow,
  requestWorkflow,
  accountWorkflow,
  scanWorkflow,
  malwareWorkflow,
  scanOcrWorkflow,
  scanQaWorkflow,
  ocrPageWorkflow,
  visitItemWorkflow,
  sessionWorkflow,
  linkWorkflow,
  notificationEmailWorkflow,
  notificationReadWorkflow,
];

describe('the state-machine helper', () => {
  const m = defineMachine({
    name: 'thing',
    states: ['a', 'b', 'c'],
    transitions: { go: { from: ['a'], to: 'b' }, auto: { from: ['b'], to: 'c', system: true } },
  });

  it('refuses a table that names an unknown state', () => {
    expect(() => defineMachine({ name: 'x', states: ['a'], transitions: { go: { from: ['a'], to: 'z' } } })).toThrow(
      /unknown state "z"/,
    );
    expect(() => defineMachine({ name: 'x', states: ['a'], transitions: { go: { from: ['q'], to: 'a' } } })).toThrow(
      /unknown state "q"/,
    );
  });

  it('allows, refuses and leads to states as the table says', () => {
    expect(m.can('a', 'go')).toBe(true);
    expect(m.can('b', 'go')).toBe(false);
    expect(m.next('a', 'go')).toBe('b');
    expect(() => m.next('c', 'go')).toThrow(expect.objectContaining({ status: 409, code: 'INVALID_TRANSITION' }));
    expect(() => m.assert('a', 'nope')).toThrow(/unknown action/);
  });

  it('never offers system steps as actions', () => {
    expect(m.actions('b')).toEqual([]);
    expect(m.can('b', 'auto')).toBe(true);
    expect(m.targets('a')).toEqual(['b']);
  });
});

describe('every workflow', () => {
  it('can reach each of its states from another, except where records start', () => {
    const starts = {
      item: ['registered'],
      project: ['proposed'],
      batch: ['planned'],
      'batch entry': ['pending'],
      request: ['submitted'],
      account: ['pending'],
      scan: [],
      'malware scan': ['pending'],
      'OCR reading': ['pending'],
      'scan quality review': ['not_reviewed'],
      'OCR page': ['pending'],
      'record on this visit': ['waiting'],
      // Expiry is read from the time, not written.
      session: ['active', 'expired'],
      link: ['unused', 'expired'],
      'notification email': ['not_required', 'pending'],
      notification: ['unread'],
    };
    for (const w of ALL) {
      const reached = new Set(
        Object.values(w.transitions).flatMap((d) =>
          typeof d.to === 'string' ? [d.to] : ['cataloguing', 'awaiting_approval'],
        ),
      );
      const unreachable = w.states.filter((s) => !reached.has(s) && !starts[w.name].includes(s));
      expect(unreachable, w.name).toEqual([]);
    }
  });
});

describe('the item workflow', () => {
  it('offers the person actions the item page has always had', () => {
    expect(ITEM_ACTIONS).toEqual([
      'send_to_digitisation',
      'cancel_digitisation',
      'finish_digitisation',
      'submit_for_approval',
      'approve',
      'return',
      'withdraw',
      'discard',
      'reopen',
    ]);
    expect(itemWorkflow.actions('awaiting_approval')).toEqual(['approve', 'return']);
  });

  it('sends a digitised item for approval only when its catalogue is complete', () => {
    expect(itemWorkflow.next('digitisation', 'finish_digitisation', { missing: [] })).toBe('awaiting_approval');
    expect(itemWorkflow.next('digitisation', 'batch_complete', { missing: [{ field: 'extent' }] })).toBe('cataloguing');
  });

  it('lets a batch take an item before approval only', () => {
    expect(itemWorkflow.can('cataloguing', 'batch_capture')).toBe(true);
    expect(itemWorkflow.can('awaiting_approval', 'batch_capture')).toBe(false);
    expect(itemWorkflow.can('published', 'batch_release')).toBe(false);
  });
});

describe('the digitisation workflows', () => {
  it('approves a project only when proposed, and activates it when its first batch is planned', () => {
    expect(projectWorkflow.actions('proposed')).toEqual(['approve', 'cancel']);
    expect(projectWorkflow.next('approved', 'first_batch_planned')).toBe('active');
    expect(projectWorkflow.can('active', 'first_batch_planned')).toBe(false);
  });

  it('fails a planned batch only with its project, and a started one only by a manager', () => {
    expect(batchWorkflow.can('planned', 'fail')).toBe(false);
    expect(batchWorkflow.next('planned', 'cancelled_with_project')).toBe('failed');
    expect(batchWorkflow.can('in_progress', 'cancelled_with_project')).toBe(false);
    expect(BATCH_ACTION_NAMES).not.toContain('cancelled_with_project');
  });

  it('keeps a passed entry passed during rework, and lets a skipped entry be captured after all', () => {
    expect(entryWorkflow.can('qa_passed', 'capture')).toBe(false);
    expect(entryWorkflow.can('qa_passed', 'skip')).toBe(false);
    expect(entryWorkflow.next('skipped', 'capture')).toBe('captured');
    expect(entryWorkflow.can('skipped', 'review_pass')).toBe(false);
    expect(entryWorkflow.next('qa_failed', 'sent_back')).toBe('rework');
  });
});

describe('the request workflow', () => {
  it('follows a different path for each request type', () => {
    expect(requestCan({ type: 'enquiry', status: 'submitted' }, 'approve')).toBe(false);
    expect(requestCan({ type: 'enquiry', status: 'submitted' }, 'answer')).toBe(true);
    expect(requestCan({ type: 'visit', status: 'submitted' }, 'approve')).toBe(true);
    expect(requestCan({ type: 'visit', status: 'approved' }, 'complete')).toBe(true);
    expect(requestCan({ type: 'copy', status: 'approved' }, 'complete')).toBe(false);
    expect(requestCan({ type: 'copy', status: 'approved' }, 'deliver')).toBe(true);
  });

  it('treats submitted and approved requests as open', () => {
    expect(isOpen({ status: 'approved' })).toBe(true);
    expect(isOpen({ status: 'completed' })).toBe(false);
  });
});

describe('the account workflow', () => {
  it('only lets the owner activate an invited account, and suspends only active ones', () => {
    expect(accountWorkflow.actions('pending')).toEqual(['deactivate', 'reset_password']);
    expect(accountWorkflow.can('pending', 'accept_invitation')).toBe(true);
    expect(accountWorkflow.actions('active')).toEqual(['suspend', 'deactivate', 'reset_password']);
    expect(accountWorkflow.actions('deactivated')).toEqual(['activate']);
  });

  it('says why an account cannot be used', () => {
    expect(inactiveReason({ status: 'active' })).toBeNull();
    expect(inactiveReason({ status: 'suspended' })).toBe('status_suspended');
    expect(inactiveReason({ status: 'active', accountExpiresAt: new Date(Date.now() - 1000) })).toBe('expired');
  });
});

describe('the scan workflows', () => {
  it('re-processes only failed scans, and never a quarantined one', () => {
    expect(scanWorkflow.actions('failed')).toEqual(['reprocess']);
    expect(scanWorkflow.can('quarantined', 'process')).toBe(false);
    expect(scanWorkflow.can('ready', 'failed')).toBe(false);
    expect(malwareWorkflow.can('infected', 'clean')).toBe(false);
    expect(malwareWorkflow.next('error', 'clean')).toBe('clean');
  });

  it('runs OCR again only when it is not already running, and records an interruption', () => {
    expect(scanOcrWorkflow.can('running', 'rerun')).toBe(false);
    expect(scanOcrWorkflow.can('pending', 'rerun')).toBe(false);
    expect(scanOcrWorkflow.next('succeeded', 'rerun')).toBe('running');
    expect(scanOcrWorkflow.next('running', 'interrupted')).toBe('failed');
    expect(scanQaWorkflow.next('failed', 'passed')).toBe('passed');
  });
});

describe('the OCR page workflow', () => {
  it('makes a page searchable exactly when it is approved', () => {
    expect(ocrPageFields('approved')).toEqual({
      reviewStatus: 'approved',
      approvedForSearch: true,
      needsReview: false,
    });
    expect(ocrPageFields('corrected')).toEqual({
      reviewStatus: 'corrected',
      approvedForSearch: false,
      needsReview: true,
    });
    expect(ocrPageWorkflow.can('approved', 'approve')).toBe(false);
    expect(ocrPageWorkflow.next('approved', 'correct')).toBe('corrected');
  });
});

describe('the timestamp-kept workflows', () => {
  it('reads where an item on a visit is', () => {
    expect(visitItemState({})).toBe('waiting');
    expect(visitItemState({ issuedAt: new Date() })).toBe('out');
    expect(visitItemState({ issuedAt: new Date(), returnedAt: new Date() })).toBe('returned');
    expect(visitItemWorkflow.can('returned', 'issue')).toBe(false);
  });

  it('reads a session and refuses unknown revocation reasons', () => {
    const later = new Date(Date.now() + 60_000);
    expect(sessionState({ expiresAt: later })).toBe('active');
    expect(sessionState({ expiresAt: later, revokedAt: new Date(), replacedById: 'x' })).toBe('rotated');
    expect(sessionState({ expiresAt: later, revokedAt: new Date() })).toBe('revoked');
    expect(sessionState({ expiresAt: new Date(Date.now() - 1) })).toBe('expired');
    expect(sessionWorkflow.can('rotated', 'rotate')).toBe(false);
    expect(revocation('logout').revokedReason).toBe('logout');
    expect(() => revocation('because')).toThrow(/Unknown session revocation reason/);
  });

  it('reads an email link', () => {
    expect(linkState({ expiresAt: new Date(Date.now() + 60_000) })).toBe('unused');
    expect(linkState({ expiresAt: new Date(Date.now() + 60_000), usedAt: new Date() })).toBe('used');
    expect(linkState({ expiresAt: new Date(Date.now() - 1) })).toBe('expired');
    expect(linkWorkflow.can('expired', 'use')).toBe(false);
  });

  it('only records an email as sent or failed while it is pending', () => {
    expect(emailTransition('failed')).toEqual({ where: { emailStatus: ['pending'] }, set: { emailStatus: 'failed' } });
    expect(notificationEmailWorkflow.can('sent', 'failed')).toBe(false);
  });
});
