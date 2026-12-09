/**
 * The life of a user account as one table, and the single test of whether an account may be used now.
 *
 *   pending ─▶ active ⇄ suspended
 *      │          │          │
 *      └──────────┴──────────┴─▶ deactivated ─▶ active (reactivated)
 *
 * Accounts created by an administrator start active, with a temporary password the person must change at first
 * sign-in. A pending account (an emailed invitation not yet accepted, or a self-registered searcher who has not
 * verified their email) becomes active when its owner accepts or verifies, or when an administrator resets its
 * password; "activate" itself only brings back suspended or deactivated accounts. Being locked out
 * after failed sign-ins, having to change the password and the account's expiry date are separate conditions on top
 * of the status, checked by `inactiveReason` and the sign-in code.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { USER_STATUSES } from '../database/models/identity.js';

export const accountWorkflow = defineMachine({
  name: 'account',
  states: USER_STATUSES,
  transitions: {
    accept_invitation: { from: ['pending', 'active'], to: 'active', system: true },
    verify_email: { from: ['pending'], to: 'active', system: true },
    activate: { from: ['suspended', 'deactivated'], to: 'active' },
    suspend: { from: ['active'], to: 'suspended' },
    deactivate: { from: ['pending', 'active', 'suspended'], to: 'deactivated' },
    // An administrator issues a temporary password; the person must change it at their next sign-in.
    reset_password: { from: ['pending', 'active'], to: 'active' },
    // The command-line administrator reset: the way back in when no administrator can sign in.
    emergency_reset: { from: USER_STATUSES, to: 'active', system: true },
  },
});

/**
 * Says why an account cannot be used now, or nothing when it can. Used when signing in, refreshing a session and on
 * every authenticated request, so all three apply the same rules.
 *
 * @param {{ status: string, accountExpiresAt?: Date|string|null }} user The account.
 * @param {Date} [now=new Date()] The time to judge expiry by.
 * @returns {null|'expired'|`status_${string}`}
 */
export function inactiveReason(user, now = new Date()) {
  if (user.status !== 'active') return `status_${user.status}`;
  if (user.accountExpiresAt && new Date(user.accountExpiresAt) < now) return 'expired';
  return null;
}
