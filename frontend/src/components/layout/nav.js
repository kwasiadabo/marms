/**
 * Staff navigation menu: groups of links, each shown only to users holding one of its permissions. The server
 * enforces the same permissions on every page and request.
 *
 * @author Kwasi Adabo Boakye
 */

import {
  LayoutDashboard,
  BookOpen,
  PackagePlus,
  Inbox,
  ScrollText,
  Users,
  Shield,
  Settings,
  Activity,
  Library,
  Building2,
  ScanLine,
  ScanText,
  Armchair,
  IdCard,
  Wallet,
  SearchX,
  ClipboardCheck,
  History,
  PackageOpen,
  Clapperboard,
} from 'lucide-react';

export const NAV = [
  {
    group: 'Overview',
    items: [{ label: 'Dashboard', to: '/staff', icon: LayoutDashboard, any: ['dashboard.view'], end: true }],
  },
  {
    group: 'Archiving',
    items: [
      {
        label: 'Accessions',
        to: '/staff/accessions',
        icon: PackageOpen,
        any: ['accessions.create', 'accessions.approve'],
      },
      { label: 'Records', to: '/staff/items', icon: BookOpen, any: ['items.read'], end: true },
      { label: 'Register a record', to: '/staff/items/new', icon: PackagePlus, any: ['items.create'] },
      { label: 'Locations', to: '/staff/shelves', icon: Library, any: ['shelves.manage'] },
      { label: 'Record groups', to: '/staff/units', icon: Building2, any: ['units.manage'] },
    ],
  },
  {
    group: 'Digitisation',
    items: [
      {
        label: 'Projects & batches',
        to: '/staff/digitisation',
        icon: ScanLine,
        any: ['digitisation.manage', 'digitisation.capture', 'digitisation.qa'],
      },
      { label: 'OCR review', to: '/staff/ocr', icon: ScanText, any: ['ocr.review'] },
    ],
  },
  {
    group: 'Audio-visual',
    items: [
      {
        label: 'Recordings',
        to: '/staff/recordings',
        icon: Clapperboard,
        any: ['av.manage', 'av.transcribe', 'av.translate', 'av.review'],
      },
    ],
  },
  {
    group: 'Search room',
    items: [
      { label: 'Desk', to: '/staff/searchroom', icon: Armchair, any: ['searchroom.desk', 'access.approve'] },
      {
        label: 'Searchers',
        to: '/staff/searchers',
        icon: IdCard,
        any: ['searchers.register', 'searchers.approve', 'searchroom.desk'],
      },
      { label: 'Requests', to: '/staff/requests', icon: Inbox, any: ['requests.manage'] },
      {
        label: 'Cashier',
        to: '/staff/cashier',
        icon: Wallet,
        any: ['payments.receive', 'payments.report', 'payments.void'],
      },
    ],
  },
  {
    group: 'Safeguarding',
    items: [
      { label: 'Missing register', to: '/staff/missing', icon: SearchX, any: ['stock.audit', 'searchroom.desk'] },
      { label: 'Stocktaking', to: '/staff/stocktakes', icon: ClipboardCheck, any: ['stock.audit'] },
      { label: 'Searcher history', to: '/staff/history', icon: History, any: ['stock.audit', 'audit.read'] },
    ],
  },
  {
    group: 'Administration',
    items: [
      { label: 'Users', to: '/staff/users', icon: Users, any: ['users.manage'] },
      { label: 'Roles & permissions', to: '/staff/roles', icon: Shield, any: ['roles.manage', 'users.manage'] },
      { label: 'Settings', to: '/staff/settings', icon: Settings, any: ['settings.manage'] },
      { label: 'System health', to: '/staff/system', icon: Activity, any: ['system.health'] },
      { label: 'Audit trail', to: '/staff/audit', icon: ScrollText, any: ['audit.read'] },
    ],
  },
];

/**
 * Returns the menu groups and links the user may see; empty groups are removed.
 *
 * @param {string[]} [permissions=[]] The user's permissions.
 * @returns {Array<{ group: string, items: object[] }>}
 */
export function visibleNav(permissions = []) {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.any.some((p) => permissions.includes(p))) })).filter(
    (g) => g.items.length,
  );
}
