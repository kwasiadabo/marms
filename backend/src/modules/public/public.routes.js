/**
 * Public portal routes, mounted at /api/v1/public. No account is needed.
 *
 * - GET /summary gives the figures and recent items for the home page.
 * - GET /items searches the catalogue; GET /items/:id shows an item.
 * - GET /files/:fileId/(view|thumbnail) shows a scan of an open item; GET /files/:fileId/text returns its OCR text.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid, boolish } from '../../validators/common.js';
import { ITEM_TYPES } from '../../database/models/library.js';
import { sendStoredFile } from '../../services/fileDelivery.js';
import * as portal from './public.service.js';

const router = Router();

const year = z.coerce.number().int().min(1000).max(3000).optional();
const searchQuery = z.object({
  q: z.string().trim().max(300).optional(),
  itemType: z.enum(ITEM_TYPES).optional(),
  language: z.string().trim().max(100).optional(),
  yearFrom: year,
  yearTo: year,
  hasScans: boolish.optional(),
  sort: z.enum(['relevance', 'newest', 'title', 'year_asc', 'year_desc']).default('relevance'),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(20),
});

/**
 * @openapi
 * /public/summary:
 *   get: { tags: [Public], security: [], summary: Figures and recent items for the portal home page, responses: { 200: { description: Summary } } }
 */
router.get('/summary', async (req, res) => {
  res.json({ data: await portal.portalSummary() });
});

/**
 * @openapi
 * /public/items:
 *   get: { tags: [Public], security: [], summary: Search the catalogue, responses: { 200: { description: Paged results with counts per type } } }
 */
router.get('/items', validate({ query: searchQuery }), async (req, res) => {
  const { rows, count, typeCounts } = await portal.searchCatalogue(req.query);
  const { page, pageSize } = req.query;
  res.json({ data: rows, meta: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize), typeCounts } });
});

/**
 * @openapi
 * /public/items/{id}:
 *   get: { tags: [Public], security: [], summary: A published item, with its scans when open, responses: { 200: { description: Item }, 404: { description: Not found or not public } } }
 */
router.get('/items/:id', validate({ params: idParams }), async (req, res) => {
  res.json({ data: await portal.getPublicItem(req.params.id) });
});

/**
 * @openapi
 * /public/files/{fileId}/text:
 *   get: { tags: [Public], security: [], summary: OCR text of a scan of an open item, responses: { 200: { description: Text } } }
 */
router.get('/files/:fileId/text', validate({ params: z.object({ fileId: uuid }) }), async (req, res) => {
  const file = await portal.getPublicFileOr404(req.params.fileId);
  res.json({ data: { id: file.id, text: file.ocrText || '' } });
});

/**
 * @openapi
 * /public/files/{fileId}/{variant}:
 *   get: { tags: [Public], security: [], summary: "A scan of an open item: view (viewing copy) or thumbnail", responses: { 200: { description: File } } }
 */
router.get(
  '/files/:fileId/:variant',
  validate({ params: z.object({ fileId: uuid, variant: z.enum(['view', 'thumbnail']) }) }),
  async (req, res) => {
    const file = await portal.getPublicFileOr404(req.params.fileId);
    await sendStoredFile(req, res, file, req.params.variant, { cache: 'public, max-age=600' });
  },
);

export default router;
