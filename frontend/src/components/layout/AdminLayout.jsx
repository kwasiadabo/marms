/**
 * Layout of the staff interface: a navy navigation rail (icons, with labels when expanded), a white top bar with the
 * page title, record search, help, notifications and user menu, and the page content.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  CircleHelp,
  LogOut,
  Menu,
  Search,
  User,
  X,
  Globe,
  KeyRound,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../store/auth.js';
import { useUi } from '../../store/ui.js';
import { useSignOut } from '../../hooks/useSignOut.js';
import { visibleNav } from './nav.js';
import { cn, Button } from '../ui/index.js';
import { relative } from '../../utils/format.js';
import { Logo, Mark } from './Logo.jsx';
import { Credits } from './Credits.jsx';
import { TitleSlotContext } from './PageHeader.jsx';

// Links kept at the foot of the rail rather than in their group, as in most admin consoles.
const FOOT = new Set(['/staff/settings']);

/**
 * Renders one navigation link: an icon tile on the rail, an icon and label when expanded. On the rail the label is
 * shown as a tooltip on hover and keyboard focus (fixed, so the scrolling rail does not clip it).
 *
 * @param {object} props
 * @param {object} props.item The link (label, to, icon, end).
 * @param {boolean} props.collapsed Show the icon only.
 * @param {(tip: { label: string, top: number }|null) => void} props.onTip Shows or hides the tooltip.
 * @param {() => void} [props.onNavigate] Called after the link is followed.
 * @returns {JSX.Element}
 */
function NavItem({ item: i, collapsed, onTip, onNavigate }) {
  /**
   * Shows the label beside the tile, vertically centred on it.
   *
   * @param {import('react').SyntheticEvent<HTMLElement>} e The hover or focus event.
   */
  const show = (e) => {
    if (!collapsed) return;
    const r = e.currentTarget.getBoundingClientRect();
    onTip({ label: i.label, top: r.top + r.height / 2 });
  };
  return (
    <NavLink
      to={i.to}
      end={i.end}
      onClick={onNavigate}
      aria-label={collapsed ? i.label : undefined}
      onMouseEnter={show}
      onFocus={show}
      onMouseLeave={() => onTip(null)}
      onBlur={() => onTip(null)}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-lg text-[13.5px] font-medium transition-colors',
          collapsed ? 'mx-auto h-10 w-10 justify-center' : 'px-3 py-2',
          isActive
            ? 'bg-white/12 text-white shadow-[inset_2px_0_0_var(--color-accent-300)]'
            : 'text-brand-100/85 hover:bg-white/6 hover:text-white',
        )
      }
    >
      <i.icon className="h-[19px] w-[19px] shrink-0" strokeWidth={1.75} aria-hidden />
      {!collapsed && <span className="truncate">{i.label}</span>}
    </NavLink>
  );
}

/**
 * Renders the navigation groups the user may see, highlighting the current page. On the rail the groups are
 * separated by short rules; expanded, they are headed by their names. Settings sits at the foot.
 *
 * @param {object} props
 * @param {boolean} props.collapsed Show icons only.
 * @param {() => void} [props.onNavigate] Called after a link is followed (closes the mobile menu).
 * @returns {JSX.Element|null}
 */
function Sidebar({ collapsed, onNavigate }) {
  const user = useAuth((s) => s.user);
  const [tip, setTip] = useState(null);
  const all = visibleNav(user?.permissions);
  const groups = all
    .map((g) => ({ ...g, items: g.items.filter((i) => !FOOT.has(i.to)) }))
    .filter((g) => g.items.length);
  const foot = all.flatMap((g) => g.items).filter((i) => FOOT.has(i.to));
  return (
    <>
      <nav aria-label="Main" className={cn('flex-1 overflow-y-auto pb-4', collapsed ? 'px-0' : 'px-3')}>
        {groups.map((g, gi) => (
          <div key={g.group} className={collapsed ? '' : 'mt-5'}>
            {collapsed ? (
              gi > 0 && <div className="mx-auto my-3 h-px w-7 bg-white/12" aria-hidden />
            ) : (
              <p className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-brand-200/70">
                {g.group}
              </p>
            )}
            <ul className={cn(collapsed ? 'mt-2 space-y-1.5' : 'space-y-0.5')}>
              {g.items.map((i) => (
                <li key={i.to}>
                  <NavItem item={i} collapsed={collapsed} onTip={setTip} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {foot.length > 0 && (
        <ul className={cn('space-y-1 py-3', collapsed ? 'px-0' : 'px-3')}>
          {foot.map((i) => (
            <li key={i.to}>
              <NavItem item={i} collapsed={collapsed} onTip={setTip} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      )}
      {collapsed && tip && (
        <div
          role="presentation"
          style={{ top: tip.top }}
          className="pointer-events-none fixed left-[78px] z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs font-medium text-white shadow-lg"
        >
          {tip.label}
        </div>
      )}
    </>
  );
}

/**
 * Returns the label of the menu link that best matches the current path, used as the top-bar title on pages
 * without a page heading.
 *
 * @param {string} pathname Current path.
 * @param {string[]} [permissions] The user's permissions.
 * @returns {string}
 */
function sectionOf(pathname, permissions) {
  const items = visibleNav(permissions).flatMap((g) => g.items);
  const match = items
    .filter((i) => (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(`${i.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return match?.label || 'Manhyia Archives';
}

/**
 * Notification bell with the unread count and the latest notifications, refreshed every minute. Notifications can
 * be opened and marked as read individually or all at once; the panel closes when clicking outside it.
 *
 * @returns {JSX.Element}
 */
function Notifications() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const ref = useRef(null);
  const { data } = useQuery({
    queryKey: ['notifications', 'latest'],
    queryFn: () => api.get('/notifications', { params: { pageSize: 8 } }).then((r) => r.data),
    refetchInterval: 60_000,
  });
  const markAll = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markOne = useMutation({
    mutationFn: (id) => api.post(`/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  useEffect(() => {
    /**
     * Closes the notifications panel when a click lands outside it.
     *
     * @param {MouseEvent} e The click.
     */
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const unread = data?.meta?.unread || 0;
  return (
    <div className="relative" ref={ref}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell className="h-[19px] w-[19px]" strokeWidth={1.75} />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-accent-500 px-1 text-[9.5px] font-bold leading-4 text-brand-900 ring-2 ring-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[22rem] max-w-[calc(100vw-1rem)] rounded-lg border border-line bg-white shadow-[0_12px_32px_-8px_rgb(16_24_40/0.18)]">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                className="text-xs font-semibold text-brand-700 hover:underline"
                onClick={() => markAll.mutate()}
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-line overflow-y-auto">
            {(data?.data || []).map((n) => (
              <li key={n.id}>
                <Link
                  to={n.link || '#'}
                  onClick={() => {
                    if (!n.readAt) markOne.mutate(n.id);
                    setOpen(false);
                  }}
                  className={cn('block px-4 py-3 text-sm hover:bg-canvas', !n.readAt && 'bg-brand-50/50')}
                >
                  <p className="font-semibold">{n.title}</p>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-ink-soft">{n.body}</p>}
                  <p className="mt-1 text-xs text-ink-soft">{relative(n.createdAt)}</p>
                </Link>
              </li>
            ))}
            {!data?.data?.length && (
              <li className="px-4 py-8 text-center text-sm text-ink-soft">You are all caught up.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Menu with the user's name and main role, links to their account and security settings, and sign-out.
 *
 * @returns {JSX.Element}
 */
function UserMenu() {
  const [open, setOpen] = useState(false);
  const user = useAuth((s) => s.user);
  const signOut = useSignOut();
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 hover:bg-canvas"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-700 text-xs font-bold text-white">
          {user?.fullName
            ?.split(' ')
            .map((p) => p[0])
            .slice(0, 2)
            .join('')}
        </span>
        <span className="hidden text-left md:block">
          <span className="block text-[13px] font-semibold leading-4">{user?.fullName}</span>
          <span className="block text-[11.5px] capitalize text-ink-soft">{user?.roles?.[0]?.replace(/_/g, ' ')}</span>
        </span>
        <ChevronDown className="hidden h-3.5 w-3.5 text-ink-soft md:block" aria-hidden />
      </button>
      {open && (
        <div
          className="absolute right-0 z-30 mt-2 w-56 rounded-lg border border-line bg-white p-1.5 shadow-[0_12px_32px_-8px_rgb(16_24_40/0.18)]"
          onMouseLeave={() => setOpen(false)}
        >
          <Link
            to="/staff/account"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-canvas"
            onClick={() => setOpen(false)}
          >
            <User className="h-4 w-4" /> My account
          </Link>
          <Link
            to="/staff/account?tab=security"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-canvas"
            onClick={() => setOpen(false)}
          >
            <KeyRound className="h-4 w-4" /> Password & sessions
          </Link>
          <Link
            to="/"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-canvas"
            onClick={() => setOpen(false)}
          >
            <Globe className="h-4 w-4" /> Public finding aids
          </Link>
          <button
            type="button"
            onClick={() => signOut()}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-red-700 hover:bg-red-50"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Item search box in the top bar, shown to staff who can see items. It opens the items list with the search.
 *
 * @returns {JSX.Element}
 */
function GlobalSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const can = useAuth((s) => s.can);
  if (!can('items.read')) return null;
  return (
    <form
      role="search"
      className="relative hidden w-72 xl:block"
      onSubmit={(e) => {
        e.preventDefault();
        navigate(`/staff/items?q=${encodeURIComponent(q)}`);
      }}
    >
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"
        aria-hidden
      />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Find a record…"
        aria-label="Find a record by title, reference or location"
        className="h-9 w-full rounded-md border border-line bg-canvas pl-9 pr-3 text-sm placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-[3px] focus:ring-brand-600/25"
      />
    </form>
  );
}

/**
 * Renders the staff layout around the current page. The mobile menu closes on navigation, and the rail can be
 * expanded to show labels. Page headings put their title in the top bar; pages without one show their section.
 *
 * @returns {JSX.Element}
 */
export function AdminLayout() {
  const { sidebarCollapsed, toggleSidebar, mobileNavOpen, setMobileNav } = useUi();
  const user = useAuth((s) => s.user);
  const location = useLocation();
  const [titleSlot, setTitleSlot] = useState(null);
  useEffect(() => {
    setMobileNav(false);
  }, [location.pathname, setMobileNav]);
  return (
    <TitleSlotContext.Provider value={titleSlot}>
      <div className="flex min-h-screen bg-canvas">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg"
        >
          Skip to content
        </a>
        <aside
          className={cn(
            'sticky top-0 hidden h-screen shrink-0 flex-col bg-night transition-[width] duration-200 lg:flex print:hidden',
            sidebarCollapsed ? 'w-[72px]' : 'w-68',
          )}
        >
          <div className={cn('flex h-16 shrink-0 items-center', sidebarCollapsed ? 'justify-center' : 'px-5')}>
            {sidebarCollapsed ? (
              <Link to="/staff" aria-label="Manhyia Archives home">
                <Mark className="h-auto w-14" />
              </Link>
            ) : (
              <Logo inverted />
            )}
          </div>
          <Sidebar collapsed={sidebarCollapsed} />
          {!sidebarCollapsed && <Credits stacked className="border-t border-white/10 px-5 py-3 text-brand-100/50" />}
          <button
            type="button"
            onClick={toggleSidebar}
            className={cn(
              'flex h-11 shrink-0 items-center gap-2 border-t border-white/10 text-xs font-medium text-brand-100/80 hover:text-white',
              sidebarCollapsed ? 'justify-center' : 'px-5',
            )}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : undefined}
          >
            {sidebarCollapsed ? (
              <ChevronsRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronsLeft className="h-4 w-4" /> Collapse
              </>
            )}
          </button>
        </aside>
        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileNav(false)} />
            <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-night">
              <div className="flex h-16 items-center justify-between px-5">
                <Logo inverted />
                <button
                  type="button"
                  onClick={() => setMobileNav(false)}
                  aria-label="Close navigation"
                  className="text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <Sidebar collapsed={false} onNavigate={() => setMobileNav(false)} />
              <Credits stacked className="border-t border-white/10 px-5 py-3 text-brand-100/50" />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8 print:hidden">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Open navigation"
              onClick={() => setMobileNav(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex min-w-0 flex-1 items-center">
              <div ref={setTitleSlot} className="peer min-w-0" />
              <p className="hidden truncate text-lg font-semibold text-ink peer-empty:block">
                {sectionOf(location.pathname, user?.permissions)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <GlobalSearch />
              <Button
                variant="ghost"
                size="icon"
                to="/help"
                target="_blank"
                rel="noreferrer"
                aria-label="Help and user manual"
                title="Help"
              >
                <CircleHelp className="h-[19px] w-[19px]" strokeWidth={1.75} />
              </Button>
              <Notifications />
              <span className="mx-1.5 hidden h-7 w-px bg-line sm:block" aria-hidden />
              <UserMenu />
            </div>
          </header>
          <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <Outlet />
          </main>
        </div>
      </div>
    </TitleSlotContext.Provider>
  );
}
