/**
 * Session store (Zustand): the signed-in user, whether the session is known, and permission checks for the
 * interface.
 *
 * Permission checks here only decide what to show; the server enforces every permission independently.
 *
 * @author Kwasi Adabo Boakye
 */

import { create } from 'zustand';

export const useAuth = create((set, get) => ({
  user: null,
  status: 'unknown', // unknown | authenticated | anonymous
  // signedOut: the user chose to sign out, so the sign-in page should not offer to return to the page they left.
  signedOut: false,
  setUser: (user) => set({ user, status: user ? 'authenticated' : 'anonymous', signedOut: false }),
  clear: ({ signedOut = false } = {}) => set({ user: null, status: 'anonymous', signedOut }),
  can: (...perms) => {
    const p = get().user?.permissions || [];
    return perms.every((x) => p.includes(x));
  },
  canAny: (...perms) => {
    const p = get().user?.permissions || [];
    return perms.some((x) => p.includes(x));
  },
}));

/**
 * Tells whether a user should see the staff interface: a staff account holding at least one staff permission.
 * Library members use the public portal and their own requests page instead.
 *
 * @param {object|null} user The signed-in user.
 * @returns {boolean}
 */
export const isStaff = (user) =>
  Boolean(
    user?.userType === 'staff' &&
    user?.permissions?.some((p) => ['dashboard.view', 'items.read', 'users.manage', 'audit.read'].includes(p)),
  );
