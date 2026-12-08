/**
 * Permission catalogue and default role matrix.
 *
 * `PERMISSIONS` lists every permission code the server checks, grouped by functional area. `ROLES` defines the four
 * staff roles of the Manhyia Archives and the role given to members of the public who register on the portal.
 *
 * This file is only the initial configuration: the seeder copies it into the database, and administrators can change
 * role permissions afterwards. The defaults follow least privilege: the Administrator manages accounts and settings
 * but does not catalogue or approve items, and only the Head Librarian can approve an item for the public portal.
 *
 * @author Kwasi Adabo Boakye
 */

export const PERMISSIONS = {
  dashboard: ['dashboard.view'],
  items: ['items.read', 'items.create', 'items.catalogue', 'items.approve', 'items.withdraw'],
  shelves: ['shelves.manage'],
  units: ['units.manage'],
  files: ['files.upload', 'files.manage'],
  digitisation: ['digitisation.manage', 'digitisation.capture', 'digitisation.qa', 'ocr.review'],
  requests: ['requests.make', 'requests.manage'],
  administration: ['users.manage', 'roles.manage', 'settings.manage', 'system.health'],
  audit: ['audit.read'],
};

export const ALL_PERMISSIONS = Object.values(PERMISSIONS).flat();

export const PERMISSION_DESCRIPTIONS = {
  'dashboard.view': 'See the staff dashboard and work queues',
  'items.read': 'See every item, including staff-only items and items not yet published',
  'items.create': 'Register new items with their basic details',
  'items.catalogue': 'Edit the catalogue description of items and send them on in the workflow',
  'items.approve': 'Approve items for the public portal, or return them for changes',
  'items.withdraw': 'Withdraw published items from the public portal',
  'shelves.manage': 'Set up the list of shelves that items are placed on',
  'units.manage': 'Set up the library units that items and digitisation projects belong to',
  'files.upload': 'Upload scans and check their OCR text',
  'files.manage': 'Reorder, re-process and remove scans before an item is published',
  'digitisation.manage': 'Propose and approve digitisation projects, plan batches, and complete or fail them',
  'digitisation.capture': 'Capture the items in a digitisation batch and send it for quality review',
  'digitisation.qa': 'Review the quality of a batch captured by someone else, and approve it or ask for rework',
  'ocr.review': 'Correct the machine-read text of scans page by page and approve it for search',
  'requests.make': 'Make visit, copy and enquiry requests on the public portal',
  'requests.manage': 'Handle visit, copy and enquiry requests from the public',
  'users.manage': 'Create, change and deactivate user accounts',
  'roles.manage': 'Change which permissions each role has',
  'settings.manage': 'Change library settings',
  'system.health': 'See system health and disk space',
  'audit.read': 'Read the audit trail',
};

export const ROLES = {
  administrator: {
    name: 'Administrator',
    description: 'Manages user accounts, roles and settings. Does not catalogue or approve items.',
    sensitive: true,
    permissions: [
      'dashboard.view',
      'items.read',
      'shelves.manage',
      'units.manage',
      'users.manage',
      'roles.manage',
      'settings.manage',
      'system.health',
      'audit.read',
    ],
  },
  archivist: {
    name: 'Archivist',
    description:
      'Registers and catalogues items, sends them for digitisation or approval, and runs the reading room (visits and enquiries).',
    permissions: [
      'dashboard.view',
      'items.read',
      'items.create',
      'items.catalogue',
      'files.upload',
      'files.manage',
      'digitisation.qa',
      'ocr.review',
      'requests.manage',
    ],
  },
  digitisation_officer: {
    name: 'Digitisation Officer',
    description:
      "Captures the items in digitisation batches, reviews the quality of colleagues' batches and checks the OCR text.",
    permissions: [
      'dashboard.view',
      'items.read',
      'files.upload',
      'files.manage',
      'digitisation.capture',
      'digitisation.qa',
      'ocr.review',
    ],
  },
  head_librarian: {
    name: 'Head Librarian',
    description:
      'Approves items for the public portal or returns them for changes, withdraws published items and oversees requests.',
    sensitive: true,
    permissions: [
      'dashboard.view',
      'items.read',
      'items.create',
      'items.catalogue',
      'items.approve',
      'items.withdraw',
      'shelves.manage',
      'units.manage',
      'files.upload',
      'files.manage',
      'digitisation.manage',
      'digitisation.qa',
      'ocr.review',
      'requests.manage',
      'audit.read',
    ],
  },
  member: {
    name: 'Library member',
    description: 'A member of the public who searches the catalogue and makes visit, copy and enquiry requests.',
    permissions: ['requests.make'],
  },
};

// Role given to people who register on the public portal.
export const PUBLIC_ROLE = 'member';
