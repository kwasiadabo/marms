/**
 * HTTP routes for library items and their scans, mounted at /api/v1/items. Staff only.
 *
 * - GET / searches items with filters and counts per status ("items.read").
 * - POST / registers a newly arrived item ("items.create").
 * - GET /:id shows an item with its scans, history and the actions available ("items.read").
 * - PATCH /:id saves catalogue changes; who may edit depends on the stage (see items.service.js).
 * - POST /:id/transition takes a workflow action, such as send_to_digitisation or approve.
 * - POST /:id/files uploads scans ("files.upload"); they are then processed in the background.
 * - PATCH /:id/files/:fileId changes a scan's label or OCR text, or marks the OCR as checked ("files.upload").
 * - PUT /:id/files/order sets the order of the scans; DELETE /:id/files/:fileId removes a scan;
 *   POST /:id/files/:fileId/reprocess retries a scan whose processing failed ("files.manage").
 * - GET /:id/files/:fileId/(original|view|thumbnail) streams the original, the viewing copy or the thumbnail.
 * - GET /:id/files/:fileId/ocr returns a scan's OCR text.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { models, sequelize } from '../../database/models/index.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid } from '../../validators/common.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { diskUpload, storeTempFile, cleanupFiles, SCAN_TYPES } from '../../services/upload.service.js';
import { enqueueFiles } from '../../services/processing.service.js';
import { scanWorkflow } from '../../workflows/scan.workflow.js';
import { sendStoredFile } from '../../services/fileDelivery.js';
import * as items from './items.service.js';
import { latestPages, summarise } from '../../services/ocrReview.service.js';
import { openEntryFor } from '../digitisation/digitisation.service.js';
import {
  registerSchema,
  updateSchema,
  transitionSchema,
  listQuery,
  fileUpdateSchema,
  fileOrderSchema,
} from './items.validators.js';

const router = Router();
router.use(authenticate);

const fileParams = z.object({ id: uuid, fileId: uuid });

/**
 * Loads a scan that belongs to the given item and has not been removed, or fails with 404.
 *
 * @param {string} itemId Identifier of the item.
 * @param {string} fileId Identifier of the scan.
 * @param {object} [options] Extra Sequelize options.
 * @returns {Promise<object>}
 */
async function getFileOr404(itemId, fileId, options = {}) {
  const file = await models.ItemFile.findOne({ where: { id: fileId, itemId, deletedAt: null }, ...options });
  if (!file) throw notFound('Scan');
  return file;
}

/**
 * Fails unless scans of the item can be changed at its current stage.
 *
 * @param {object} item The item.
 * @param {{ transaction?: import('sequelize').Transaction }} [opts]
 * @returns {Promise<void>}
 * @throws {AppError} 409 once the item has gone for approval or later, or while its batch is under review.
 */
async function assertFilesEditable(item, opts = {}) {
  if (!items.FILE_EDIT_STATUSES.includes(item.status))
    throw conflict('Scans cannot be changed once a record has gone for approval. Ask for it to be returned first.');
  // In a digitisation batch, scans are fixed from the moment capture is sent for processing until rework is asked
  // for, so quality review sees exactly what was captured.
  const entry = await openEntryFor(item.id, opts);
  if (entry && ['processing', 'quality_review', 'approved'].includes(entry.batch.status))
    throw conflict(
      `This record's scans are under review in digitisation batch ${entry.batch.batchNumber} and cannot be changed now.`,
    );
}

/**
 * @openapi
 * /items:
 *   get: { tags: [Items], summary: Search items (items.read), responses: { 200: { description: Paged items with counts per status } } }
 *   post: { tags: [Items], summary: Register a new item (items.create), responses: { 201: { description: Registered } } }
 */
router.get('/', requirePermission('items.read'), validate({ query: listQuery }), async (req, res) => {
  const { rows, count, statusCounts } = await items.listItems(req.query);
  const { page, pageSize } = req.query;
  res.json({
    data: rows,
    meta: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize), statusCounts },
  });
});

router.post('/', requirePermission('items.create'), validate({ body: registerSchema }), async (req, res) => {
  const item = await items.registerItem(req.body, req.user);
  res.status(201).json({ data: await items.getItemDetail(item.id, req.user) });
});

/**
 * @openapi
 * /items/{id}:
 *   get: { tags: [Items], summary: An item with its scans and history (items.read), responses: { 200: { description: Item } } }
 *   patch: { tags: [Items], summary: Save catalogue changes, responses: { 200: { description: Item } } }
 */
router.get('/:id', requirePermission('items.read'), validate({ params: idParams }), async (req, res) => {
  res.json({ data: await items.getItemDetail(req.params.id, req.user) });
});

router.patch(
  '/:id',
  requirePermission('items.read'),
  validate({ params: idParams, body: updateSchema }),
  async (req, res) => {
    await items.updateItem(req.params.id, req.body, req.user);
    res.json({ data: await items.getItemDetail(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /items/{id}/transition:
 *   post: { tags: [Items], summary: Take a workflow action on an item, responses: { 200: { description: Item } } }
 */
router.post(
  '/:id/transition',
  requirePermission('items.read'),
  validate({ params: idParams, body: transitionSchema }),
  async (req, res) => {
    await items.transitionItem(req.params.id, req.body, req.user);
    res.json({ data: await items.getItemDetail(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /items/{id}/files:
 *   post: { tags: [Items], summary: Upload scans (files.upload), responses: { 201: { description: The new scans, now processing } } }
 */
router.post('/:id/files', requirePermission('files.upload'), diskUpload().array('files', 50), async (req, res) => {
  const uploads = req.files || [];
  try {
    const parsed = idParams.safeParse(req.params);
    if (!parsed.success) throw notFound('Item');
    if (!uploads.length) throw badRequest('Choose at least one file');
    const item = await items.getItemOr404(req.params.id);
    await assertFilesEditable(item);
    const stored = [];
    for (const f of uploads)
      stored.push({ ...(await storeTempFile(f, { area: 'scans', allowed: SCAN_TYPES })), name: f.originalname });
    const created = await sequelize.transaction(async (t) => {
      const last = await models.ItemFile.max('sequence', {
        where: { itemId: item.id, deletedAt: null },
        transaction: t,
      });
      const rows = [];
      for (const [i, s] of stored.entries()) {
        rows.push(
          await models.ItemFile.create(
            {
              itemId: item.id,
              sequence: (last || 0) + i + 1,
              originalFilename: s.name.slice(0, 500),
              mediaType: s.mediaType,
              sizeBytes: s.size,
              sha256: s.sha256,
              storageKey: s.storageKey,
              status: 'processing',
              ocrStatus: 'pending',
              uploadedById: req.user.id,
            },
            { transaction: t },
          ),
        );
      }
      await models.ItemEvent.create(
        {
          itemId: item.id,
          action: 'scans_added',
          userId: req.user.id,
          details: { count: rows.length, files: rows.map((r) => r.originalFilename).slice(0, 50) },
        },
        { transaction: t },
      );
      await audit(
        {
          action: 'item.files_uploaded',
          resourceType: 'Item',
          resourceId: item.id,
          metadata: { files: rows.map((r) => ({ id: r.id, name: r.originalFilename, sha256: r.sha256 })) },
        },
        { transaction: t },
      );
      return rows;
    });
    await enqueueFiles(created.map((r) => r.id));
    res.status(201).json({ data: created.map((r) => ({ id: r.id, originalFilename: r.originalFilename })) });
  } catch (err) {
    await cleanupFiles(uploads);
    throw err;
  }
});

/**
 * @openapi
 * /items/{id}/files/order:
 *   put: { tags: [Items], summary: Set the order of an item's scans (files.manage), responses: { 200: { description: Reordered } } }
 */
router.put(
  '/:id/files/order',
  requirePermission('files.manage'),
  validate({ params: idParams, body: fileOrderSchema }),
  async (req, res) => {
    await sequelize.transaction(async (t) => {
      const item = await items.getItemOr404(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
      await assertFilesEditable(item, { transaction: t });
      const files = await models.ItemFile.findAll({ where: { itemId: item.id, deletedAt: null }, transaction: t });
      const ids = new Set(files.map((f) => f.id));
      if (req.body.fileIds.length !== ids.size || req.body.fileIds.some((id) => !ids.has(id)))
        throw badRequest("List every one of the record's scans exactly once");
      for (const [i, id] of req.body.fileIds.entries())
        await models.ItemFile.update({ sequence: i + 1 }, { where: { id }, transaction: t });
      await audit({ action: 'item.files_reordered', resourceType: 'Item', resourceId: item.id }, { transaction: t });
    });
    res.json({ data: { ok: true } });
  },
);

/**
 * @openapi
 * /items/{id}/files/{fileId}:
 *   patch: { tags: [Items], summary: Change a scan's label or OCR text, or mark its OCR as checked (files.upload), responses: { 200: { description: Scan } } }
 *   delete: { tags: [Items], summary: Remove a scan before the item goes for approval (files.manage), responses: { 200: { description: Removed } } }
 */
router.patch(
  '/:id/files/:fileId',
  requirePermission('files.upload'),
  validate({ params: fileParams, body: fileUpdateSchema }),
  async (req, res) => {
    const item = await items.getItemOr404(req.params.id);
    // Labels may still be corrected after publication by those who approve items. OCR text is corrected page by
    // page under /ocr.
    if (!items.FILE_EDIT_STATUSES.includes(item.status) && !req.user.permissions.has('items.approve'))
      throw forbidden('Scans cannot be changed at this stage');
    if (item.status === 'withdrawn') throw forbidden('Reopen this record before changing it');
    const file = await getFileOr404(item.id, req.params.fileId);
    const changes = { ...req.body };
    await sequelize.transaction(async (t) => {
      await file.update(changes, { transaction: t });
      await audit(
        {
          action: 'item.file_updated',
          resourceType: 'ItemFile',
          resourceId: file.id,
          metadata: { itemId: item.id, fields: Object.keys(changes) },
        },
        { transaction: t },
      );
    });
    res.json({ data: { id: file.id, label: file.label } });
  },
);

router.delete(
  '/:id/files/:fileId',
  requirePermission('files.manage'),
  validate({ params: fileParams }),
  async (req, res) => {
    await sequelize.transaction(async (t) => {
      const item = await items.getItemOr404(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
      await assertFilesEditable(item, { transaction: t });
      const file = await getFileOr404(item.id, req.params.fileId, { transaction: t });
      await file.update({ deletedAt: new Date(), deletedById: req.user.id }, { transaction: t });
      await models.ItemEvent.create(
        { itemId: item.id, action: 'scan_removed', userId: req.user.id, details: { file: file.originalFilename } },
        { transaction: t },
      );
      await audit(
        { action: 'item.file_removed', resourceType: 'ItemFile', resourceId: file.id, metadata: { itemId: item.id } },
        { transaction: t },
      );
    });
    res.json({ data: { ok: true } });
  },
);

/**
 * @openapi
 * /items/{id}/files/{fileId}/reprocess:
 *   post: { tags: [Items], summary: Retry processing a scan that failed (files.manage), responses: { 200: { description: Queued } } }
 */
router.post(
  '/:id/files/:fileId/reprocess',
  requirePermission('files.manage'),
  validate({ params: fileParams }),
  async (req, res) => {
    const file = await getFileOr404(req.params.id, req.params.fileId);
    if (!scanWorkflow.can(file.status, 'reprocess'))
      throw conflict('Only scans whose processing failed can be re-processed');
    await audit({ action: 'item.file_reprocess', resourceType: 'ItemFile', resourceId: file.id });
    await enqueueFiles([file.id]);
    res.json({ data: { ok: true } });
  },
);

/**
 * @openapi
 * /items/{id}/files/{fileId}/ocr:
 *   get: { tags: [Items], summary: A scan's approved OCR text and its review state (items.read), responses: { 200: { description: OCR text } } }
 */
router.get(
  '/:id/files/:fileId/ocr',
  requirePermission('items.read'),
  validate({ params: fileParams }),
  async (req, res) => {
    const file = await getFileOr404(req.params.id, req.params.fileId);
    res.json({
      data: {
        id: file.id,
        ocrStatus: file.ocrStatus,
        // Only the approved pages: the text search reads.
        ocrText: file.ocrText,
        ocrConfidence: file.ocrConfidence,
        ocrEngine: file.ocrEngine,
        ocrCheckedAt: file.ocrCheckedAt,
        review: summarise(await latestPages(file)),
      },
    });
  },
);

/**
 * @openapi
 * /items/{id}/files/{fileId}/{variant}:
 *   get: { tags: [Items], summary: "Stream a scan: original, view (viewing copy) or thumbnail (items.read)", responses: { 200: { description: File } } }
 */
router.get(
  '/:id/files/:fileId/:variant',
  requirePermission('items.read'),
  validate({ params: fileParams.extend({ variant: z.enum(['original', 'view', 'thumbnail']) }) }),
  async (req, res) => {
    const file = await getFileOr404(req.params.id, req.params.fileId);
    if (file.status === 'quarantined') throw forbidden('This file failed the malware scan and cannot be opened');
    await sendStoredFile(req, res, file, req.params.variant, { download: req.query.download === '1' });
  },
);

export default router;
