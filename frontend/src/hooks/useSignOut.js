/**
 * Sign-out shared by the staff workspace and the public portal.
 *
 * @author Kwasi Adabo Boakye
 */

import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api.js';
import { useAuth } from '../store/auth.js';

/**
 * Returns a function that signs out on the server, clears the stored user and every cached response (so nothing
 * from this account is left for the next person at the computer), and goes to the given page.
 *
 * The user is marked as having signed out on purpose, so the sign-in page does not offer to return to the page they
 * left: whoever signs in next (perhaps with another role) starts from their own home page.
 *
 * @returns {(to?: string) => Promise<void>} Signs out, then goes to `to` (the sign-in page by default).
 */
export function useSignOut() {
  const clear = useAuth((s) => s.clear);
  const navigate = useNavigate();
  const qc = useQueryClient();
  return useCallback(
    async (to = '/login') => {
      await api.post('/auth/logout').catch(() => {});
      // Leave first (flushSync: the new page is on screen before the next line runs), then forget the user. Clearing
      // the user while a page that needs a sign-in is still showing would let that page's guard redirect to the
      // sign-in page instead.
      await navigate(to, { replace: true, flushSync: true });
      clear({ signedOut: true });
      qc.clear();
      toast.success('You have signed out');
    },
    [clear, navigate, qc],
  );
}
