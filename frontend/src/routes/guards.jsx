/**
 * Route guards. They decide what the interface shows; the server enforces the same rules independently on every
 * request.
 *
 * @author Kwasi Adabo Boakye
 */

import { Navigate, useLocation } from 'react-router-dom';
import { useAuth, isStaff } from '../store/auth.js';
import { Button, EmptyState } from '../components/ui/index.js';
import { ShieldOff } from 'lucide-react';

/**
 * Shows the page only to signed-in users; others are sent to the sign-in page and returned here afterwards.
 *
 * @param {object} props
 * @param {import('react').ReactNode} props.children The protected page.
 * @returns {JSX.Element|null}
 */
export function RequireAuth({ children }) {
  const user = useAuth((s) => s.user);
  const location = useLocation();
  if (!user) return <Navigate to={signInPath(location)} replace />;
  // Someone signing in with a temporary password chooses their own before anything else.
  if (user.mustChangePassword && !['/account', '/staff/account'].includes(location.pathname))
    return <Navigate to={`${isStaff(user) ? '/staff/account' : '/account'}?tab=security&required=1`} replace />;
  return children;
}

/**
 * The sign-in address for someone who is not signed in: it returns them to this page afterwards, unless they have
 * just signed out on purpose (then whoever signs in next starts from their own home page).
 *
 * @param {{ pathname: string, search: string }} location The current location.
 * @returns {string}
 */
function signInPath(location) {
  if (useAuth.getState().signedOut) return '/login';
  return `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
}

/**
 * Shows the staff interface only to staff. Searchers are sent to their own area, and staff who must change a
 * temporary password are sent to the password page first.
 *
 * @param {object} props
 * @param {import('react').ReactNode} props.children The protected page.
 * @returns {JSX.Element|null}
 */
export function RequireStaff({ children }) {
  const user = useAuth((s) => s.user);
  const location = useLocation();
  if (!user) return <Navigate to={signInPath(location)} replace />;
  if (!isStaff(user)) return <Navigate to="/my" replace />;
  if (user.mustChangePassword && !location.pathname.startsWith('/staff/account'))
    return <Navigate to="/staff/account?tab=security&required=1" replace />;
  return children;
}

/**
 * Shows a page only if the user holds at least one of the listed permissions; otherwise explains that access is not
 * permitted, with a way back to the dashboard. Straight after signing in the user is taken to the dashboard instead,
 * since they did not choose the page themselves (they were being returned to where the last session ended).
 *
 * @param {object} props
 * @param {string[]} props.any Permissions, any one of which is sufficient.
 * @param {import('react').ReactNode} props.children The protected page.
 * @returns {JSX.Element|null}
 */
export function RequirePerm({ any, children }) {
  const perms = useAuth((s) => s.user?.permissions || []);
  const location = useLocation();
  if (!any.some((p) => perms.includes(p))) {
    if (location.state?.fromLogin) return <Navigate to="/staff" replace />;
    return (
      <EmptyState
        icon={ShieldOff}
        title="Access not permitted"
        description="Your role does not include access to this area. Ask an administrator if you need it."
        action={
          <Button variant="secondary" to="/staff">
            Go to the dashboard
          </Button>
        }
      />
    );
  }
  return children;
}
