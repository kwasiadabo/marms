/**
 * HTTP routes for safeguarding the records, mounted at /api/v1/safeguarding.
 *
 * - GET /missing, GET /missing/:id, POST /missing: the missing and misplaced register, and reporting a record ("stock.audit"; staff at
 *   the desk can also report).
 * - POST /missing/:id/found, /write-off (Senior Archivist, "items.withdraw") and /reopen.
 * - GET /items/:itemId: a record's register entries, condition notes and who has had it ("items.read").
 * - POST /items/:itemId/conditions: note a record's condition after an inspection ("stock.audit").
 * - GET /stocktakes, POST /stocktakes, GET /stocktakes/:id: stocktaking ("stock.audit").
 * - PATCH /stocktakes/:id/entries/:entryId, POST /stocktakes/:id/entries (a record found that belongs elsewhere),
 *   POST /stocktakes/:id/mark-present, /complete and /cancel.
 * - GET /history: the searcher history, who had which record and when, with `format=csv` to download it
 *   ("stock.audit" or "audit.read").
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid, optionalText, requiredText, isoDate } from '../../validators/common.js';
import { paginationSchema, paged } from '../../utils/pagination.js';
import {
  MISSING_KINDS,
  MISSING_STATUSES,
  STOCKTAKE_RESULTS,
  STOCKTAKE_STATUSES,
} from '../../database/models/safeguarding.js';
import { CONDITIONS_AT_DESK } from '../../database/models/searchroom.js';
import { audit } from '../../services/audit.service.js';
import * as svc from './safeguarding.service.js';

const router = Router();
router.use(authenticate);

const AUDIT = requirePermission('stock.audit');
const stocktakeParams = z.object({ id: uuid });

/**
 * @openapi
 * /safeguarding/missing:
 *   get: { tags: [Safeguarding], summary: The missing and misplaced register (stock.audit), responses: { 200: { description: Paged } } }
 *   post: { tags: [Safeguarding], summary: Report a record missing or misplaced (stock.audit or searchroom.desk), responses: { 201: { description: Entry } } }
 */
router.get(
  '/missing',
  requireAnyPermission('stock.audit', 'searchroom.desk'),
  validate({
    query: paginationSchema.extend({
      status: z.enum(MISSING_STATUSES).optional(),
      kind: z.enum(MISSING_KINDS).optional(),
      itemId: uuid.optional(),
    }),
  }),
  async (req, res) => {
    paged(res, await svc.listMissing(req.query), req.query);
  },
);

router.post(
  '/missing',
  requireAnyPermission('stock.audit', 'searchroom.desk'),
  validate({
    body: z
      .object({
        itemId: uuid,
        kind: z.enum(MISSING_KINDS).default('missing'),
        details: requiredText(2000),
        lastSeen: optionalText(500),
        foundAt: optionalText(500),
      })
      .strict(),
  }),
  async (req, res) => {
    res.status(201).json({ data: await svc.reportMissing({ ...req.body, source: 'report' }, req.user) });
  },
);

router.get(
  '/missing/:id',
  requireAnyPermission('stock.audit', 'searchroom.desk'),
  validate({ params: idParams }),
  async (req, res) => {
    res.json({ data: await svc.getMissing(req.params.id) });
  },
);

for (const [path, action] of [
  ['found', 'found'],
  ['write-off', 'write_off'],
  ['reopen', 'reopen'],
]) {
  router.post(
    `/missing/:id/${path}`,
    validate({ params: idParams, body: z.object({ note: requiredText(2000), foundAt: optionalText(500) }) }),
    async (req, res) => {
      res.json({ data: await svc.resolveMissing(req.params.id, action, req.body, req.user) });
    },
  );
}

/**
 * @openapi
 * /safeguarding/items/{itemId}:
 *   get: { tags: [Safeguarding], summary: A record's register entries, condition notes and who has had it (items.read), responses: { 200: { description: Summary } } }
 */
router.get(
  '/items/:itemId',
  requirePermission('items.read'),
  validate({ params: z.object({ itemId: uuid }) }),
  async (req, res) => {
    res.json({ data: await svc.itemSafeguarding(req.params.itemId) });
  },
);

router.post(
  '/items/:itemId/conditions',
  AUDIT,
  validate({
    params: z.object({ itemId: uuid }),
    body: z.object({ condition: z.enum(CONDITIONS_AT_DESK), notes: optionalText(2000) }).strict(),
  }),
  async (req, res) => {
    const note = await svc.recordCondition(req.params.itemId, { ...req.body, source: 'inspection' }, req.user);
    await audit({
      action: 'item.condition_noted',
      resourceType: 'Item',
      resourceId: req.params.itemId,
      after: { condition: req.body.condition },
      reason: req.body.notes,
    });
    res.status(201).json({ data: note });
  },
);

/**
 * @openapi
 * /safeguarding/stocktakes:
 *   get: { tags: [Safeguarding], summary: Stocktakes with their counts (stock.audit), responses: { 200: { description: List } } }
 *   post: { tags: [Safeguarding], summary: Start a stocktake of a record group, class or location (stock.audit), responses: { 201: { description: Stocktake } } }
 */
router.get(
  '/stocktakes',
  AUDIT,
  validate({ query: z.object({ status: z.enum(STOCKTAKE_STATUSES).optional() }) }),
  async (req, res) => {
    res.json({ data: await svc.listStocktakes(req.query) });
  },
);

router.post(
  '/stocktakes',
  AUDIT,
  validate({
    body: z
      .object({
        unitId: uuid.optional(),
        classId: uuid.optional(),
        shelfId: uuid.optional(),
        title: optionalText(255),
        notes: optionalText(2000),
      })
      .strict(),
  }),
  async (req, res) => {
    const st = await svc.startStocktake(req.body, req.user);
    res.status(201).json({ data: await svc.getStocktake(st.id) });
  },
);

router.get('/stocktakes/:id', AUDIT, validate({ params: stocktakeParams }), async (req, res) => {
  res.json({ data: await svc.getStocktake(req.params.id) });
});

router.patch(
  '/stocktakes/:id/entries/:entryId',
  AUDIT,
  validate({
    params: z.object({ id: uuid, entryId: uuid }),
    body: z
      .object({
        result: z.enum(STOCKTAKE_RESULTS),
        condition: z.enum(CONDITIONS_AT_DESK).nullable().optional(),
        foundAt: optionalText(500),
        note: optionalText(1000),
      })
      .strict(),
  }),
  async (req, res) => {
    res.json({ data: await svc.checkEntry(req.params.id, req.params.entryId, req.body, req.user) });
  },
);

router.post(
  '/stocktakes/:id/entries',
  AUDIT,
  validate({
    params: stocktakeParams,
    body: z
      .object({
        itemId: uuid.optional(),
        reference: optionalText(60),
        condition: z.enum(CONDITIONS_AT_DESK).optional(),
        note: optionalText(1000),
      })
      .strict()
      .refine((v) => v.itemId || v.reference, { message: 'Enter the reference', path: ['reference'] }),
  }),
  async (req, res) => {
    res.status(201).json({ data: await svc.addUnexpected(req.params.id, req.body, req.user) });
  },
);

router.post('/stocktakes/:id/mark-present', AUDIT, validate({ params: stocktakeParams }), async (req, res) => {
  res.json({ data: { marked: await svc.markRemainingPresent(req.params.id, req.user) } });
});

router.post('/stocktakes/:id/complete', AUDIT, validate({ params: stocktakeParams }), async (req, res) => {
  res.json({ data: await svc.completeStocktake(req.params.id, req.user) });
});

router.post(
  '/stocktakes/:id/cancel',
  AUDIT,
  validate({ params: stocktakeParams, body: z.object({ reason: requiredText(1000) }) }),
  async (req, res) => {
    res.json({ data: await svc.cancelStocktake(req.params.id, req.body.reason, req.user) });
  },
);

/**
 * @openapi
 * /safeguarding/history:
 *   get: { tags: [Safeguarding], summary: Searcher history, who had which record and when; format=csv downloads it (stock.audit or audit.read), responses: { 200: { description: Paged or CSV } } }
 */
router.get(
  '/history',
  requireAnyPermission('stock.audit', 'audit.read'),
  validate({
    query: paginationSchema.extend({
      userId: uuid.optional(),
      itemId: uuid.optional(),
      from: isoDate,
      to: isoDate,
      format: z.enum(['json', 'csv']).default('json'),
    }),
  }),
  async (req, res) => {
    const filters = { ...req.query, from: req.query.from || undefined, to: req.query.to || undefined };
    if (req.query.format === 'csv') {
      const { rows } = await svc.history({ ...filters, all: true });
      await audit({
        action: 'searcher_history.exported',
        resourceType: 'Production',
        after: { rows: rows.length, ...filters },
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="searcher-history.csv"');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(svc.historyCsv(rows));
    }
    paged(res, await svc.history(filters), req.query);
  },
);

export default router;
