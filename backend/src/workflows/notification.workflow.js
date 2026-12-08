/**
 * Notifications as explicit tables: whether the person has read it, and what became of its email.
 *
 * Reading:  unread ─▶ read
 * Email:    not_required (in-app only, final);  pending ─▶ sent / failed
 *
 * Sending is retried a few times in the background before an email is recorded as failed. The writes are
 * conditional on the current state (an update only matches rows still in the `from` state), so a late retry can
 * never turn "sent" back into "failed".
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';

export const EMAIL_STATUSES = ['not_required', 'pending', 'sent', 'failed'];

export const notificationEmailWorkflow = defineMachine({
  name: 'notification email',
  states: EMAIL_STATUSES,
  transitions: {
    sent: { from: ['pending'], to: 'sent', system: true },
    failed: { from: ['pending'], to: 'failed', system: true },
  },
});

export const notificationReadWorkflow = defineMachine({
  name: 'notification',
  states: ['unread', 'read'],
  transitions: { read: { from: ['unread'], to: 'read' } },
});

/**
 * The `where` condition that matches only rows an email transition may still apply to, with the fields to set.
 *
 * @param {string} action "sent" or "failed".
 * @returns {{ where: object, set: object }}
 */
export function emailTransition(action) {
  const def = notificationEmailWorkflow.transitions[action];
  return { where: { emailStatus: def.from }, set: { emailStatus: def.to } };
}
