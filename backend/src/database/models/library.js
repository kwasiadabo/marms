/**
 * Sequelize model definitions for the library's holdings and the public's requests.
 *
 * - A Shelf is one place in the stacks where items are kept, such as "Stack B, shelf 4". Staff choose an item's shelf
 *   from this list instead of typing it, so the same shelf is always written the same way. Shelves are grouped by
 *   area (a room or a run of stacks) and retired rather than deleted once items have been placed on them.
 * - A Unit is one of the library's units (sections or departments, such as a special collection). Every item and
 *   digitisation project belongs to one. The Administrator and Senior Archivist set them up; a unit in use is retired
 *   rather than deleted.
 * - An Item is one physical holding of the Manhyia Archives (a book, pamphlet, manuscript, photograph and so on) with
 *   its catalogue description, shelf location and access level. It moves through a short workflow: registered,
 *   cataloguing, digitisation (only when scans are wanted), awaiting approval and published, and can be withdrawn.
 * - An ItemFile is one uploaded scan of an item. The original is kept untouched; a viewing copy, a thumbnail and the
 *   OCR text are made from it after a malware scan.
 * - An ItemEvent records each step of an item's workflow with who took it and any note, for the item's history.
 * - A Request is something a registered member of the public asks for: a reading-room visit, a copy or scan of an
 *   item, or an answer to an enquiry. RequestItems name the items involved and record their issue and return in the
 *   reading room; RequestMessages hold the conversation between the member and staff.
 *
 * The status and type lists exported here are the single source of the allowed values; services and validators
 * import them rather than repeating the values.
 *
 * @author Kwasi Adabo Boakye
 */

import { pk, fk, str, req, text, bool, int, big, date, dateOnly, dec, status, enumStr, json } from './_helpers.js';

export const ITEM_STATUSES = [
  'registered',
  'cataloguing',
  'digitisation',
  'awaiting_approval',
  'published',
  'withdrawn',
];
// Kinds of record held by the Manhyia Archives.
export const ITEM_TYPES = [
  'file',
  'volume',
  'court_docket',
  'record_book',
  'minute_book',
  'correspondence',
  'stool_history',
  'account_book',
  'report',
  'map_plan',
  'photograph',
  'publication',
  'newspaper',
  'recording',
  'other',
];
// Access to a record:
// - open: described in the public finding aids, produced in the search room, and its digitised images are shown to
//   registered searchers with a valid ticket or pass;
// - closed: described publicly but not produced or shown until `closedUntil` (by default thirty years after the
//   record's last date), after which it is treated as open;
// - restricted: described publicly, but each production or viewing needs the Archivist's approval;
// - staff_only: not in the public finding aids at all.
export const ACCESS_LEVELS = ['open', 'closed', 'restricted', 'staff_only'];
// The nature of a case in a court docket or record book.
export const CASE_NATURES = [
  'land',
  'cocoa_farm',
  'debt',
  'trespass',
  'inheritance',
  'marriage',
  'adultery',
  'defamation',
  'chieftaincy',
  'stool_property',
  'assault',
  'other',
];
export const ACQUISITION_METHODS = ['purchase', 'donation', 'deposit', 'exchange', 'transfer', 'unknown'];
export const CONDITIONS = ['good', 'fair', 'poor', 'fragile', 'damaged'];

export const FILE_STATUSES = ['processing', 'ready', 'failed', 'quarantined'];
export const OCR_STATUSES = ['not_applicable', 'pending', 'running', 'succeeded', 'failed'];
export const MALWARE_STATUSES = ['pending', 'clean', 'infected', 'skipped', 'error'];
export const QA_FILE_STATUSES = ['not_reviewed', 'passed', 'failed'];

// visit: a booked visit with records fetched in advance; copy: copies of records; certification: certified copies
// (authentication of documents); research: research done by staff for someone who cannot visit; enquiry: a question.
export const REQUEST_TYPES = ['visit', 'copy', 'certification', 'research', 'enquiry'];
export const REQUEST_STATUSES = ['submitted', 'approved', 'completed', 'declined', 'cancelled'];

/**
 * Defines the library models on the given connection.
 *
 * @param {import('sequelize').Sequelize} sequelize Connection to define the models on.
 * @returns {Record<string, import('sequelize').ModelStatic>} The defined models keyed by name.
 */
export default function defineLibrary(sequelize) {
  const Shelf = sequelize.define(
    'Shelf',
    {
      id: pk(),
      name: req(255),
      area: str(120),
      notes: str(500),
      active: bool(true),
    },
    { tableName: 'Shelves', indexes: [{ unique: true, fields: ['name'] }, { fields: ['area'] }] },
  );

  const Unit = sequelize.define(
    'Unit',
    {
      id: pk(),
      code: req(20),
      name: req(200),
      description: str(1000),
      active: bool(true),
    },
    {
      tableName: 'Units',
      indexes: [
        { unique: true, fields: ['name'] },
        { unique: true, fields: ['code'] },
      ],
    },
  );

  // A class (or sub-class) within a record group, such as MAG 1/6 "Land and Boundary Disputes". `code` is the part
  // of the reference after the group's code ("6", or "2/1" for a sub-class).
  const RecordClass = sequelize.define(
    'RecordClass',
    {
      id: pk(),
      unitId: fk(false),
      code: req(40),
      title: req(500),
      dateRange: str(60),
      notes: str(2000),
      active: bool(true),
    },
    { tableName: 'RecordClasses', indexes: [{ unique: true, fields: ['unitId', 'code'] }] },
  );

  const Item = sequelize.define(
    'Item',
    {
      id: pk(),
      referenceCode: req(40),
      status: status(ITEM_STATUSES, 'registered'),
      itemType: status(ITEM_TYPES, 'file'),
      title: req(1000),
      creator: str(500),
      publisher: str(500),
      placeOfPublication: str(255),
      dateExpression: str(255),
      yearStart: int(),
      yearEnd: int(),
      language: str(100),
      subjects: json('subjects', []),
      description: text(),
      extent: str(255),
      condition: enumStr(CONDITIONS),
      callNumber: str(120),
      shelfId: fk(),
      unitId: fk(),
      classId: fk(),
      // The archival reference, such as "MAG 1/6/23": record group, class, then the record's number in the class.
      archivalReference: str(60),
      // The former reference written on the record, such as "(0079)" or "No. 26/30-32".
      identifier: str(120),
      volumes: int(),
      remarks: str(2000),
      closedUntil: dateOnly(),
      // Court dockets and record books.
      court: str(60),
      caseNumber: str(60),
      plaintiff: str(500),
      defendant: str(500),
      caseNature: enumStr(CASE_NATURES),
      // Stool histories.
      stool: str(255),
      division: str(255),
      informant: str(255),
      recorder: str(255),
      // The accession the record came in with.
      accessionId: fk(),
      acquisitionMethod: enumStr(ACQUISITION_METHODS),
      acquiredFrom: str(255),
      acquisitionDate: dateOnly(),
      acquisitionNote: str(2000),
      rightsStatement: str(1000),
      accessLevel: status(ACCESS_LEVELS, 'open'),
      copiesAllowed: bool(true),
      needsDigitisation: bool(false),
      internalNotes: str(4000),
      returnNote: str(2000),
      withdrawalReason: str(2000),
      registeredById: fk(),
      cataloguedById: fk(),
      submittedById: fk(),
      submittedAt: date(),
      approvedById: fk(),
      publishedAt: date(),
      withdrawnById: fk(),
      withdrawnAt: date(),
    },
    {
      version: true,
      indexes: [
        { unique: true, fields: ['referenceCode'] },
        { fields: ['status'] },
        { fields: ['itemType'] },
        { fields: ['accessLevel'] },
        { fields: ['yearStart'] },
        { fields: ['shelfId'] },
        { fields: ['unitId'] },
        { fields: ['classId'] },
        { fields: ['accessionId'] },
        { fields: ['archivalReference'] },
        { fields: ['plaintiff'] },
        { fields: ['defendant'] },
      ],
    },
  );

  const ItemFile = sequelize.define(
    'ItemFile',
    {
      id: pk(),
      itemId: fk(false),
      sequence: int(1),
      label: str(255),
      originalFilename: req(500),
      mediaType: str(150),
      sizeBytes: big(),
      sha256: str(64),
      storageKey: str(600),
      accessKey: str(600),
      thumbnailKey: str(600),
      status: status(FILE_STATUSES, 'processing'),
      malwareStatus: status(MALWARE_STATUSES, 'pending'),
      ocrStatus: status(OCR_STATUSES, 'not_applicable'),
      // The approved OCR text of the scan's pages, which is what search reads; empty until pages are approved.
      ocrText: text(),
      // Number of the latest OCR run, whose pages (OcrPages) are the current ones.
      ocrRun: int(0),
      ocrConfidence: dec(5, 2),
      ocrEngine: str(120),
      ocrCheckedById: fk(),
      ocrCheckedAt: date(),
      pageCount: int(),
      width: int(),
      height: int(),
      processingError: str(2000),
      // Outcome of digitisation quality review; a scan that failed review cannot be published.
      qaStatus: status(QA_FILE_STATUSES, 'not_reviewed'),
      uploadedById: fk(),
      deletedAt: date(),
      deletedById: fk(),
    },
    { indexes: [{ fields: ['itemId', 'sequence'] }, { fields: ['status'] }, { fields: ['sha256'] }] },
  );

  const ItemEvent = sequelize.define(
    'ItemEvent',
    {
      id: pk(),
      itemId: fk(false),
      action: req(60),
      fromStatus: str(40),
      toStatus: str(40),
      note: str(2000),
      userId: fk(),
      details: json('details', null),
    },
    { updatedAt: false, indexes: [{ fields: ['itemId', 'createdAt'] }] },
  );

  const Request = sequelize.define(
    'Request',
    {
      id: pk(),
      referenceNumber: req(40),
      type: status(REQUEST_TYPES, 'enquiry'),
      status: status(REQUEST_STATUSES, 'submitted'),
      requesterId: fk(false),
      subject: str(255),
      message: text(),
      purpose: str(1000),
      preferredDate: dateOnly(),
      preferredTime: str(40),
      scheduledFor: date(),
      copyDetails: str(1000),
      copyFormat: enumStr(['pdf', 'jpeg']),
      staffResponse: str(4000),
      handledById: fk(),
      decidedAt: date(),
      completedAt: date(),
      deliveredFileKey: str(600),
      deliveredFilename: str(500),
      deliveredMediaType: str(150),
      deliveredSizeBytes: big(),
      // Copies and certification: pages wanted at each size, and binding.
      pagesA4: int(0),
      pagesA3: int(0),
      binding: enumStr(['none', 'comb_small', 'comb_large', 'full']),
      // What the searcher must pay before the request is delivered, as quoted by staff, and the payment.
      quoteAmount: dec(10, 2),
      quoteNote: str(1000),
      paymentId: fk(),
      paidAt: date(),
    },
    {
      version: true,
      indexes: [
        { unique: true, fields: ['referenceNumber'] },
        { fields: ['requesterId'] },
        { fields: ['type', 'status'] },
        { fields: ['scheduledFor'] },
      ],
    },
  );

  const RequestItem = sequelize.define(
    'RequestItem',
    {
      id: pk(),
      requestId: fk(false),
      itemId: fk(false),
      issuedAt: date(),
      issuedById: fk(),
      returnedAt: date(),
      returnedById: fk(),
      note: str(1000),
    },
    { indexes: [{ unique: true, fields: ['requestId', 'itemId'] }, { fields: ['itemId'] }] },
  );

  const RequestMessage = sequelize.define(
    'RequestMessage',
    {
      id: pk(),
      requestId: fk(false),
      authorId: fk(false),
      body: req(4000),
      // Internal notes are seen by staff only; every other message is shared with the member.
      internal: bool(false),
    },
    { updatedAt: false, indexes: [{ fields: ['requestId', 'createdAt'] }] },
  );

  return { Unit, RecordClass, Shelf, Item, ItemFile, ItemEvent, Request, RequestItem, RequestMessage };
}
