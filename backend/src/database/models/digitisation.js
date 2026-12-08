/**
 * Sequelize model definitions for digitisation projects and batches, quality review and page-level OCR review.
 *
 * Ported from UG-ARMS and adapted to MARMS: a batch's entries point at the library's own items (there are no
 * accessions or boxes), and the files captured for an entry are that item's scans.
 *
 * - A QualityProfile is a capture standard (resolution, colour, bit depth, formats) a project can follow.
 * - A DigitisationProject groups batches of work; it is proposed, then approved by someone else before work starts.
 * - A DigitisationBatch moves through capture, processing and quality review before it is approved and completed.
 * - A DigitisationItem is one library item in a batch, with its capture and review status.
 * - A QualityAssuranceReview records one reviewer's verdict on an entry (or on one of its scans).
 * - An OcrPage holds the machine-read text of one page of a scan, and an OcrRevision every version of that text.
 *   Page text becomes searchable only once someone approves it.
 *
 * The status lists exported here are the single source of the allowed states; services and validators import them.
 *
 * @author Kwasi Adabo Boakye
 */

import { pk, fk, str, req, text, bool, int, date, dateOnly, status, json, dec } from './_helpers.js';

export const PROJECT_STATUSES = ['proposed', 'approved', 'active', 'completed', 'cancelled'];
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const BATCH_STATUSES = [
  'planned',
  'in_progress',
  'processing',
  'quality_review',
  'rework_required',
  'approved',
  'completed',
  'failed',
];
// Batches whose items are still being worked on; an item can be in only one of them at a time.
export const OPEN_BATCH_STATUSES = [
  'planned',
  'in_progress',
  'processing',
  'quality_review',
  'rework_required',
  'approved',
];
export const DIGITISATION_ITEM_STATUSES = ['pending', 'captured', 'qa_passed', 'qa_failed', 'rework', 'skipped'];
export const QA_OUTCOMES = ['pass', 'fail', 'rework'];
export const QA_CHECKS = ['completeness', 'orientation', 'pageOrder', 'colour', 'resolution', 'focus', 'fileNaming'];
export const OCR_REVIEW_STATUSES = ['pending', 'corrected', 'approved'];

/**
 * Defines the digitisation and OCR review models on the given connection.
 *
 * @param {import('sequelize').Sequelize} sequelize Connection to define the models on.
 * @returns {Record<string, import('sequelize').ModelStatic>} The defined models keyed by name.
 */
export default function defineDigitisation(sequelize) {
  const QualityProfile = sequelize.define('QualityProfile', {
    id: pk(),
    name: req(200),
    materialType: req(80),
    minResolutionDpi: int(300),
    colourMode: str(40),
    bitDepth: int(),
    masterFormat: str(40),
    accessFormat: str(40),
    requiresColourTarget: bool(false),
    notes: str(2000),
    isActive: bool(true),
  });

  const DigitisationProject = sequelize.define(
    'DigitisationProject',
    {
      id: pk(),
      code: req(60),
      title: req(500),
      description: text(),
      unitId: fk(),
      qualityProfileId: fk(),
      status: status(PROJECT_STATUSES, 'proposed'),
      priority: status(PRIORITIES, 'normal'),
      startDate: dateOnly(),
      targetDate: dateOnly(),
      approvedById: fk(),
      approvedAt: date(),
      createdById: fk(),
    },
    { indexes: [{ unique: true, fields: ['code'] }, { fields: ['status'] }] },
  );

  const DigitisationBatch = sequelize.define(
    'DigitisationBatch',
    {
      id: pk(),
      projectId: fk(false),
      batchNumber: req(60),
      status: status(BATCH_STATUSES, 'planned'),
      operatorId: fk(),
      qaReviewerId: fk(),
      captureDevice: str(255),
      resolutionDpi: int(),
      colourProfile: str(80),
      bitDepth: int(),
      fileNamingPattern: str(255),
      ocrEnabled: bool(true),
      ocrLanguage: str(40, { defaultValue: 'eng' }),
      captureStartedAt: date(),
      completedAt: date(),
      notes: text(),
    },
    {
      version: true,
      indexes: [{ unique: true, fields: ['batchNumber'] }, { fields: ['projectId'] }, { fields: ['status'] }],
    },
  );

  const DigitisationItem = sequelize.define(
    'DigitisationItem',
    {
      id: pk(),
      batchId: fk(false),
      itemId: fk(false),
      sequence: int(1),
      label: req(500),
      expectedPages: int(),
      capturedPages: int(0),
      status: status(DIGITISATION_ITEM_STATUSES, 'pending'),
      notes: str(2000),
    },
    { indexes: [{ fields: ['batchId', 'sequence'] }, { fields: ['itemId'] }] },
  );

  const QualityAssuranceReview = sequelize.define(
    'QualityAssuranceReview',
    {
      id: pk(),
      batchId: fk(false),
      digitisationItemId: fk(),
      fileId: fk(),
      reviewerId: fk(false),
      outcome: status(QA_OUTCOMES),
      checks: json('checks', {}),
      comments: str(4000),
    },
    { updatedAt: false, indexes: [{ fields: ['batchId'] }] },
  );

  const OcrPage = sequelize.define(
    'OcrPage',
    {
      id: pk(),
      fileId: fk(false),
      // Which OCR run of the file produced the page; only the file's latest run is current, earlier runs are history.
      run: int(1),
      pageNumber: int(1),
      text: text(),
      confidence: dec(5, 2),
      needsReview: bool(false),
      reviewStatus: status(OCR_REVIEW_STATUSES, 'pending'),
      approvedForSearch: bool(false),
      currentRevision: int(1),
      reviewedById: fk(),
      reviewedAt: date(),
    },
    { indexes: [{ fields: ['fileId', 'run', 'pageNumber'] }] },
  );

  const OcrRevision = sequelize.define(
    'OcrRevision',
    {
      id: pk(),
      pageId: fk(false),
      revision: int(1),
      text: text(),
      source: status(['engine', 'manual']),
      editedById: fk(),
      note: str(1000),
    },
    { updatedAt: false, indexes: [{ unique: true, fields: ['pageId', 'revision'] }] },
  );

  return {
    QualityProfile,
    DigitisationProject,
    DigitisationBatch,
    DigitisationItem,
    QualityAssuranceReview,
    OcrPage,
    OcrRevision,
  };
}
