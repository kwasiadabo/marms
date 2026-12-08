/**
 * Permission catalogue and default role matrix for MARMS, the Manhyia Archives Records Management System.
 *
 * `PERMISSIONS` lists every permission code the server checks, grouped by functional area. `ROLES` defines the staff
 * roles of the Manhyia Archives (Senior Archivist, Archivist, Search Room Attendant, Cashier, Digitisation Officer,
 * Transcriber, Translator, Management and Administrator) and the role given to searchers who register on the portal.
 *
 * Internally a record is still called an "item" and a record group a "unit" (the permission codes keep those names);
 * every screen says "record" and "record group".
 *
 * This file is only the initial configuration: the seeder copies it into the database, and administrators can change
 * role permissions afterwards. The defaults follow least privilege: the Administrator manages accounts and settings
 * but does not describe, release or produce records; only the Senior Archivist releases records into the finding aids;
 * the Cashier handles money and nothing else.
 *
 * @author Kwasi Adabo Boakye
 */

export const PERMISSIONS = {
  dashboard: ['dashboard.view', 'reports.view'],
  items: ['items.read', 'items.create', 'items.catalogue', 'items.approve', 'items.withdraw', 'access.approve'],
  shelves: ['shelves.manage'],
  units: ['units.manage'],
  accessions: ['accessions.create', 'accessions.approve'],
  files: ['files.upload', 'files.manage'],
  digitisation: ['digitisation.manage', 'digitisation.capture', 'digitisation.qa', 'ocr.review'],
  audiovisual: ['av.manage', 'av.transcribe', 'av.translate', 'av.review'],
  searchroom: ['searchers.register', 'searchers.approve', 'searchroom.desk', 'copies.manage', 'stock.audit'],
  payments: ['payments.receive', 'payments.void', 'payments.report'],
  requests: ['requests.make', 'requests.manage'],
  administration: ['users.manage', 'roles.manage', 'settings.manage', 'system.health'],
  audit: ['audit.read'],
};

export const ALL_PERMISSIONS = Object.values(PERMISSIONS).flat();

export const PERMISSION_DESCRIPTIONS = {
  'dashboard.view': 'See the staff dashboard and work queues',
  'reports.view': 'See management reports: holdings, searchers, productions, takings and transcription progress',
  'items.read': 'See every record, including closed, restricted and staff-only records and those not yet available',
  'items.create': 'Register records received by the archives',
  'items.catalogue': 'Arrange and describe records (group, class, reference, access) and send them on in the workflow',
  'items.approve': 'Review described records and release them into the finding aids, or return them for changes',
  'items.withdraw': 'Withdraw records from the finding aids',
  'access.approve': 'Approve or refuse requests to see restricted records',
  'shelves.manage': 'Set up the list of storage locations (repositories, bays and shelves)',
  'units.manage': 'Set up record groups and their classes',
  'accessions.create': 'Record transfers and donations received (accessions) and their boxes and documents',
  'accessions.approve': 'Review and approve accessions, or query or reject them',
  'files.upload': 'Upload scans and recordings',
  'files.manage': 'Reorder, re-process and remove scans before a record is available',
  'digitisation.manage': 'Propose and approve digitisation projects, plan batches, and complete or fail them',
  'digitisation.capture': 'Capture the records in a digitisation batch and send it for quality review',
  'digitisation.qa': 'Review the quality of a batch captured by someone else, and approve it or ask for rework',
  'ocr.review': 'Correct the machine-read text of scans page by page and approve it for search',
  'av.manage': 'Set up recordings for transcription and translation, and assign transcribers and translators',
  'av.transcribe': 'Transcribe recordings in Twi, segment by segment',
  'av.translate': 'Translate transcriptions into English, segment by segment',
  'av.review': 'Review and approve transcriptions and translations',
  'searchers.register': "Take searchers' applications for a Searcher's Ticket or Temporary Visitor's Pass at the desk",
  'searchers.approve': "Approve searchers' applications and issue tickets and passes",
  'searchroom.desk': "Keep the visitors' book and issue records to searchers and receive them back",
  'copies.manage': 'Handle copy, certification and remote research requests',
  'stock.audit': 'Keep the missing-records register and carry out stocktaking',
  'payments.receive': 'Receive cash and MoMo payments and issue receipts',
  'payments.void': 'Cancel a receipt issued in error, with a reason',
  'payments.report': 'See payments and daily takings',
  'requests.make': 'Book visits and request records, copies, certification and research on the public portal',
  'requests.manage': 'Handle visit, copy, certification and research requests from searchers',
  'users.manage': 'Create, change and deactivate user accounts',
  'roles.manage': 'Change which permissions each role has',
  'settings.manage': 'Change system settings, including opening hours and fees',
  'system.health': 'See system health and disk space',
  'audit.read': 'Read the audit trail',
};

const STAFF_BASE = ['dashboard.view', 'items.read'];

export const ROLES = {
  administrator: {
    name: 'Administrator',
    description: 'Manages user accounts, roles and settings. Does not describe, release or produce records.',
    sensitive: true,
    permissions: [
      ...STAFF_BASE,
      'reports.view',
      'shelves.manage',
      'units.manage',
      'users.manage',
      'roles.manage',
      'settings.manage',
      'system.health',
      'audit.read',
    ],
  },
  senior_archivist: {
    name: 'Senior Archivist',
    description:
      'Heads the archives: releases described records, approves accessions, searchers and restricted access, oversees the search room, digitisation and transcription.',
    sensitive: true,
    permissions: [
      ...STAFF_BASE,
      'reports.view',
      'items.create',
      'items.catalogue',
      'items.approve',
      'items.withdraw',
      'access.approve',
      'shelves.manage',
      'units.manage',
      'accessions.create',
      'accessions.approve',
      'files.upload',
      'files.manage',
      'digitisation.manage',
      'digitisation.qa',
      'ocr.review',
      'av.manage',
      'av.review',
      'searchers.register',
      'searchers.approve',
      'searchroom.desk',
      'copies.manage',
      'stock.audit',
      'payments.void',
      'payments.report',
      'requests.manage',
      'audit.read',
    ],
  },
  archivist: {
    name: 'Archivist',
    description:
      'Receives, arranges and describes records, approves searchers and restricted access, handles copies and research requests, and keeps the missing-records register.',
    permissions: [
      ...STAFF_BASE,
      'reports.view',
      'items.create',
      'items.catalogue',
      'access.approve',
      'accessions.create',
      'files.upload',
      'files.manage',
      'digitisation.qa',
      'ocr.review',
      'av.review',
      'searchers.register',
      'searchers.approve',
      'searchroom.desk',
      'copies.manage',
      'stock.audit',
      'requests.manage',
    ],
  },
  search_room_attendant: {
    name: 'Search Room Attendant',
    description:
      "Keeps the visitors' book, takes searchers' applications, issues records to searchers and receives them back, and prepares copies.",
    permissions: [...STAFF_BASE, 'searchers.register', 'searchroom.desk', 'copies.manage', 'requests.manage'],
  },
  cashier: {
    name: 'Cashier',
    description:
      'Receives cash and MoMo payments for tickets, passes, copies, certification and research, and issues receipts.',
    permissions: ['dashboard.view', 'payments.receive', 'payments.report'],
  },
  digitisation_officer: {
    name: 'Digitisation Officer',
    description:
      "Captures the records in digitisation batches, reviews the quality of colleagues' batches and checks the OCR text.",
    permissions: [
      ...STAFF_BASE,
      'files.upload',
      'files.manage',
      'digitisation.capture',
      'digitisation.qa',
      'ocr.review',
    ],
  },
  transcriber: {
    name: 'Transcriber',
    description: 'Transcribes recordings of cases and proceedings in Twi, segment by segment.',
    permissions: [...STAFF_BASE, 'av.transcribe'],
  },
  translator: {
    name: 'Translator',
    description: 'Translates approved Twi transcriptions into English, segment by segment.',
    permissions: [...STAFF_BASE, 'av.translate'],
  },
  management: {
    name: 'Management',
    description:
      'Members of the management committee of the Institute of African Studies and Manhyia: reports and the audit trail, read only.',
    permissions: [...STAFF_BASE, 'reports.view', 'audit.read'],
  },
  searcher: {
    name: 'Searcher',
    description:
      "A member of the public with a Searcher's Ticket or Temporary Visitor's Pass: searches the finding aids, views digitised open records, books visits and requests records, copies, certification and research.",
    permissions: ['requests.make'],
  },
};

// Role given to people who register on the public portal.
export const PUBLIC_ROLE = 'searcher';
