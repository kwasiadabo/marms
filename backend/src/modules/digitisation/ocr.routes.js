/**
 * HTTP routes for page-level OCR review, mounted at /api/v1/ocr (ported from UG-ARMS). Requires "ocr.review".
 *
 * - GET /queue lists scans with OCR output (or whose OCR failed), with their page counts, how many pages are
 *   approved or flagged, and their mean confidence.
 * - GET /files/:id returns a scan's latest OCR pages for side-by-side review, with its item and earlier runs.
 * - GET /pages/:id/revisions lists every revision of a page.
 * - PUT /pages/:id saves a corrected transcription, optionally approving it.
 * - POST /files/:id/approve approves pages for search (all of them, or those listed).
 * - POST /files/:id/rerun reads the scan again with OCR, as a new run.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid } from '../../validators/common.js';
import { paginationSchema, pageParams, paged } from '../../utils/pagination.js';
import { conflict, notFound } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { queueOcrRerun } from '../../services/processing.service.js';
import * as ocr from '../../services/ocrReview.service.js';
import { scanOcrWorkflow } from '../../workflows/scan.workflow.js';

const router = Router();
router.use(authenticate, requirePermission('ocr.review'));

const REVIEW_STATES = ['needs_review', 'approved', 'failed', 'all'];

/**
 * @openapi
 * /ocr/queue:
 *   get: { tags: [OCR], summary: Scans with OCR output to review, and scans whose OCR failed, responses: { 200: { description: Paged } } }
 */
router.get(
  '/queue',
  validate({ query: paginationSchema.extend({ state: z.enum(REVIEW_STATES).default('needs_review') }) }),
  async (req, res) => {
    const { state, q } = req.query;
    // Pages of the scan's latest run that are not yet approved.
    const unapproved = sequelize.literal(
      '(SELECT COUNT(*) FROM OcrPages p WHERE p.fileId = ItemFile.id AND p.run = ItemFile.ocrRun AND p.approvedForSearch = 0)',
    );
    const where = { deletedAt: null };
    if (state === 'failed') where.ocrStatus = 'failed';
    else if (state === 'all') where.ocrStatus = { [Op.in]: ['succeeded', 'failed'] };
    else {
      where.ocrStatus = 'succeeded';
      where[Op.and] = [sequelize.where(unapproved, state === 'approved' ? '=' : '>', 0)];
    }
    const itemWhere = q
      ? { [Op.or]: [{ referenceCode: { [Op.like]: `%${q}%` } }, { title: { [Op.like]: `%${q}%` } }] }
      : undefined;
    const result = await models.ItemFile.findAndCountAll({
      where,
      attributes: [
        'id',
        'label',
        'originalFilename',
        'mediaType',
        'ocrStatus',
        'ocrConfidence',
        'ocrEngine',
        'ocrRun',
        'pageCount',
        'processingError',
        'updatedAt',
      ],
      include: [
        { model: models.Item, as: 'item', attributes: ['id', 'referenceCode', 'title', 'status'], where: itemWhere },
      ],
      ...pageParams(req.query),
      order: [['updatedAt', 'DESC']],
    });
    const ids = result.rows.map((f) => f.id);
    const pages = ids.length
      ? await models.OcrPage.findAll({
          where: { fileId: ids },
          attributes: ['fileId', 'run', 'approvedForSearch', 'needsReview', 'confidence'],
        })
      : [];
    const rows = result.rows.map((f) => ({
      ...f.get({ plain: true }),
      review: ocr.summarise(pages.filter((p) => p.fileId === f.id && p.run === f.ocrRun)),
    }));
    paged(res, { rows, count: result.count }, req.query);
  },
);

/**
 * @openapi
 * /ocr/files/{id}:
 *   get: { tags: [OCR], summary: A scan's latest OCR pages for review, responses: { 200: { description: Pages } } }
 */
router.get('/files/:id', validate({ params: idParams }), async (req, res) => {
  const file = await models.ItemFile.findOne({
    where: { id: req.params.id, deletedAt: null },
    attributes: [
      'id',
      'itemId',
      'label',
      'originalFilename',
      'mediaType',
      'pageCount',
      'status',
      'ocrStatus',
      'ocrConfidence',
      'ocrEngine',
      'ocrRun',
      'accessKey',
      'processingError',
    ],
    include: [{ model: models.Item, as: 'item', attributes: ['id', 'referenceCode', 'title', 'status'] }],
  });
  if (!file) throw notFound('Scan');
  const pages = await ocr.latestPages(file);
  const runs = await models.OcrPage.findAll({
    where: { fileId: file.id },
    attributes: [
      'run',
      [sequelize.fn('COUNT', sequelize.col('id')), 'pages'],
      [sequelize.fn('MIN', sequelize.col('createdAt')), 'createdAt'],
    ],
    group: ['run'],
    order: [['run', 'DESC']],
    raw: true,
  });
  const { accessKey, ...plain } = file.get({ plain: true });
  res.json({
    data: {
      file: { ...plain, hasView: Boolean(accessKey) },
      pages,
      runs,
      summary: ocr.summarise(pages),
    },
  });
});

/**
 * @openapi
 * /ocr/pages/{id}/revisions:
 *   get: { tags: [OCR], summary: Every revision of a page, newest first, responses: { 200: { description: List } } }
 */
router.get('/pages/:id/revisions', validate({ params: idParams }), async (req, res) => {
  res.json({
    data: await models.OcrRevision.findAll({
      where: { pageId: req.params.id },
      order: [['revision', 'DESC']],
      include: [{ model: models.User, as: 'editedBy', attributes: ['id', 'fullName'] }],
    }),
  });
});

/**
 * @openapi
 * /ocr/pages/{id}:
 *   put: { tags: [OCR], summary: Save a corrected transcription of a page, optionally approving it, responses: { 200: { description: Page } } }
 */
router.put(
  '/pages/:id',
  validate({
    params: idParams,
    body: z.object({
      text: z.string().max(500000),
      note: z.string().trim().max(1000).optional(),
      approve: z.boolean().default(false),
    }),
  }),
  async (req, res) => {
    res.json({ data: await ocr.correctPage(req.params.id, req.body, req.user) });
  },
);

/**
 * @openapi
 * /ocr/files/{id}/rerun:
 *   post: { tags: [OCR], summary: Read the scan again with OCR as a new run, responses: { 202: { description: Queued } } }
 */
router.post(
  '/files/:id/rerun',
  validate({
    params: idParams,
    body: z.object({
      language: z
        .string()
        .regex(/^[a-z_+]{3,40}$/)
        .optional(),
    }),
  }),
  async (req, res) => {
    const file = await models.ItemFile.findOne({ where: { id: req.params.id, deletedAt: null } });
    if (!file) throw notFound('Scan');
    if (file.status !== 'ready') throw conflict('Only a processed scan can be read again');
    if (!scanOcrWorkflow.can(file.ocrStatus, 'rerun')) throw conflict('OCR is already running on this scan');
    await audit({ action: 'ocr.rerun', resourceType: 'ItemFile', resourceId: file.id, metadata: req.body });
    await queueOcrRerun(file.id, req.body);
    res.status(202).json({ data: { ok: true } });
  },
);

/**
 * @openapi
 * /ocr/files/{id}/approve:
 *   post: { tags: [OCR], summary: Approve a scan's pages for search, responses: { 200: { description: Count } } }
 */
router.post(
  '/files/:id/approve',
  validate({ params: idParams, body: z.object({ pageIds: z.array(uuid).max(5000).optional() }) }),
  async (req, res) => {
    res.json({ data: { approved: await ocr.approvePages(req.params.id, req.body.pageIds, req.user) } });
  },
);

export default router;
