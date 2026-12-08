/**
 * Sign-in sessions and one-time email links as explicit tables. Both keep their state in timestamps rather than a
 * status column, so each table comes with the function that reads the state from a row.
 *
 * Session (one refresh token):
 *   active ─▶ rotated   (refreshed: replaced by the next session of its family)
 *   active ─▶ revoked   (signed out, timed out, password changed, account changed, or a reused token detected)
 *   active ─▶ expired   (past its absolute expiry; nothing is written)
 * Presenting the token of a rotated session again means it was stolen: the whole family is revoked.
 *
 * Email link (activation, email verification, password reset):
 *   unused ─▶ used      (followed, or replaced by a newer link for the same purpose)
 *   unused ─▶ expired   (past its expiry; nothing is written)
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';

export const sessionWorkflow = defineMachine({
  name: 'session',
  states: ['active', 'rotated', 'revoked', 'expired'],
  transitions: {
    rotate: { from: ['active'], to: 'rotated', system: true },
    revoke: { from: ['active'], to: 'revoked', system: true },
  },
});

// Every reason a session can be revoked for. `account_<status>` covers suspension and deactivation.
export const REVOKE_REASONS = [
  'logout',
  'idle_timeout',
  'user_revoked',
  'admin_revoked',
  'admin_reset',
  'password_reset',
  'password_changed',
  'roles_changed',
  'refresh_token_reuse',
  'account_suspended',
  'account_deactivated',
];

/**
 * Reads a session's state from its row.
 *
 * @param {{ revokedAt?: Date|null, replacedById?: string|null, expiresAt: Date }} s The session.
 * @param {Date} [now=new Date()]
 * @returns {'active'|'rotated'|'revoked'|'expired'}
 */
export function sessionState(s, now = new Date()) {
  if (s.replacedById) return 'rotated';
  if (s.revokedAt) return 'revoked';
  if (new Date(s.expiresAt) < now) return 'expired';
  return 'active';
}

/**
 * The fields that revoke active sessions, for a known reason.
 *
 * @param {string} reason One of `REVOKE_REASONS`.
 * @returns {{ revokedAt: Date, revokedReason: string }}
 * @throws {Error} For an unknown reason, a programming error.
 */
export function revocation(reason) {
  if (!REVOKE_REASONS.includes(reason)) throw new Error(`Unknown session revocation reason "${reason}"`);
  return { revokedAt: new Date(), revokedReason: reason };
}

export const linkWorkflow = defineMachine({
  name: 'link',
  states: ['unused', 'used', 'expired'],
  transitions: {
    use: { from: ['unused'], to: 'used', system: true },
    replace: { from: ['unused'], to: 'used', system: true },
  },
});

/**
 * Reads an email link's state from its row.
 *
 * @param {{ usedAt?: Date|null, expiresAt: Date }} row The link.
 * @param {Date} [now=new Date()]
 * @returns {'unused'|'used'|'expired'}
 */
export function linkState(row, now = new Date()) {
  if (row.usedAt) return 'used';
  if (new Date(row.expiresAt) <= now) return 'expired';
  return 'unused';
}
