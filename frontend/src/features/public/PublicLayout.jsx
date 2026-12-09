/**
 * Layout of the public portal: header with the library's mark, main navigation, a search box and the visitor's
 * sign-in link or account menu (with sign-out), a mobile menu, and a footer with the library's address, opening hours and contact.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { ChevronDown, Inbox, LayoutDashboard, LogOut, Menu, Search, UserRound, UserCog, X } from 'lucide-react';
import { useAuth, isStaff } from '../../store/auth.js';
import { useInstitution } from '../../store/institution.js';
import { Logo } from '../../components/layout/Logo.jsx';
import { Credits } from '../../components/layout/Credits.jsx';
import { cn } from '../../components/ui/index.js';
import { useSignOut } from '../../hooks/useSignOut.js';

const links = [
  { to: '/search', label: 'Search the finding aids' },
  { to: '/help', label: 'Visiting and copies' },
  { to: '/request?type=enquiry', label: 'Ask a question' },
];

/**
 * The pages a signed-in visitor can go to from the header: their requests and account for members, the staff
 * workspace for staff.
 *
 * @param {object} user The signed-in user.
 * @returns {Array<{ to: string, label: string, icon: import('react').ComponentType }>}
 */
const accountLinks = (user) =>
  isStaff(user)
    ? [{ to: '/staff', label: 'Staff workspace', icon: LayoutDashboard }]
    : [
        { to: '/my', label: 'My requests', icon: Inbox },
        { to: '/account', label: 'Account settings', icon: UserCog },
      ];

/**
 * Account menu for a signed-in visitor: their name, where they can go, and sign-out. Closes on a click outside, on
 * Escape and after choosing an entry.
 *
 * @param {object} props
 * @param {object} props.user The signed-in user.
 * @returns {JSX.Element}
 */
function AccountMenu({ user }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const signOut = useSignOut();
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const firstName = user.fullName?.split(' ')[0] || 'Account';
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm font-semibold hover:bg-canvas"
      >
        <UserRound className="h-4 w-4" aria-hidden />
        <span className="sr-only sm:not-sr-only">{firstName}</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-soft" aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 shadow-xl"
        >
          <p className="truncate px-3 pb-2 pt-1.5 text-xs text-ink-soft">
            Signed in as <span className="font-semibold text-ink">{user.fullName}</span>
          </p>
          {accountLinks(user).map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              role="menuitem"
              to={to}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-canvas"
            >
              <Icon className="h-4 w-4" aria-hidden /> {label}
            </Link>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={() => signOut('/')}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-red-700 hover:bg-red-50"
          >
            <LogOut className="h-4 w-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Renders the public header, the current page and the footer. Submitting the header search opens the search page
 * with the query.
 *
 * @returns {JSX.Element}
 */
export function PublicLayout() {
  const user = useAuth((s) => s.user);
  const { name, address, openingHours, contactEmail } = useInstitution();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const signOut = useSignOut();
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg"
      >
        Skip to content
      </a>
      <div className="h-1 bg-gradient-to-r from-brand-700 via-brand-600 to-accent-500" aria-hidden />
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
          <Logo to="/" />
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3 py-2 text-sm font-semibold',
                    isActive ? 'text-brand-800' : 'text-ink-soft hover:text-ink',
                  )
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <form
            role="search"
            className="relative ml-auto hidden w-64 lg:block"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(`/search?q=${encodeURIComponent(q)}`);
            }}
          >
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"
              aria-hidden
            />
            <input
              type="search"
              aria-label="Search the finding aids"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search the finding aids"
              className="h-9 w-full rounded-full border border-line bg-canvas pl-9 pr-3 text-sm focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-600/25"
            />
          </form>
          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            {user ? (
              <AccountMenu user={user} />
            ) : (
              <Link
                to="/login"
                className="shrink-0 whitespace-nowrap rounded-full bg-brand-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-800"
              >
                Sign in
              </Link>
            )}
            <button
              type="button"
              className="rounded-lg p-2 md:hidden"
              aria-label="Menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {open && (
          <nav aria-label="Mobile" className="border-t border-line px-4 py-2 md:hidden">
            {links.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                className="block rounded-lg px-3 py-2 text-sm font-semibold hover:bg-canvas"
              >
                {l.label}
              </Link>
            ))}
            {user && (
              <div className="mt-2 border-t border-line pt-2">
                {accountLinks(user).map((l) => (
                  <Link
                    key={l.to}
                    to={l.to}
                    onClick={() => setOpen(false)}
                    className="block rounded-lg px-3 py-2 text-sm font-semibold hover:bg-canvas"
                  >
                    {l.label}
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    signOut('/');
                  }}
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-700 hover:bg-red-50"
                >
                  Sign out
                </button>
              </div>
            )}
          </nav>
        )}
      </header>
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <footer className="mt-16 border-t border-line bg-brand-900 text-brand-100 print:hidden">
        <div className="mx-auto grid grid-cols-1 max-w-7xl gap-8 px-4 py-10 sm:grid-cols-3 sm:px-6">
          <div>
            <Logo to="/" inverted />
            <p className="mt-3 text-sm text-brand-100/70">
              {name}
              {address && (
                <>
                  <br />
                  {address}
                </>
              )}
            </p>
          </div>
          <div>
            <p className="text-sm font-bold text-white">Explore</p>
            <ul className="mt-2 space-y-1 text-sm">
              {links.map((l) => (
                <li key={l.to}>
                  <Link className="hover:text-white" to={l.to}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-sm font-bold text-white">Visiting the search room</p>
            {openingHours && <p className="mt-2 text-sm text-brand-100/70">{openingHours}</p>}
            <p className="mt-2 text-sm text-brand-100/70">
              Ask for records from any record's page. Create an account to apply for a Searcher's Ticket and follow your
              requests.
            </p>
            {contactEmail && (
              <p className="mt-2 text-sm text-brand-100/70">
                Email:{' '}
                <a className="font-semibold text-white hover:underline" href={`mailto:${contactEmail}`}>
                  {contactEmail}
                </a>
              </p>
            )}
          </div>
        </div>
        <div className="border-t border-white/10">
          <Credits className="mx-auto max-w-7xl px-4 py-4 text-brand-100/60 sm:px-6" />
        </div>
      </footer>
    </div>
  );
}
