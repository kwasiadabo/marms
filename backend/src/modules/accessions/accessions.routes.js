/**
 * HTTP routes for accessions, mounted at /api/v1/accessions.
 *
 * - GET /bodies, POST /bodies, PATCH /bodies/:id: the depositing bodies (reading needs "items.read"; changing needs
 *   "accessions.create").
 * - GET /, POST /: the accessions, and recording a new one ("accessions.create" or "accessions.approve" to read,
 *   "accessions.create" to record).
 * - GET /:id, PATCH /:id, PUT /:id/lines: one accession, its details and its lines.
 * - POST /:id/actions: submit, recall, approve (with a decision per line), query, reject and close.
 * - POST /:id/quarantine: put it in quarantine or release it.
 * - POST /:id/records: make records from accepted lines; PUT /:id/lines/:lineId/record: add a line to an existing
 *   record instead.
 * - POST /:id/documents, GET /:id/documents/:docId, DELETE /:id/documents/:docId: supporting documents.
 * - GET /:id/receipt: what the printed acknowledgement shows.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid, optionalText, requiredText, isoDate } from '../../validators/common.js';
import { paginationSchema } from '../../utils/pagination.js';
import { badRequest, notFound } from '../../utils/errors.js';
import {
  ACCESSION_METHODS,
  ACCESSION_STATUSES,
  BODY_KINDS,
  DOCUMENT_TYPES,
  LINE_STATUSES,
} from '../../database/models/accessions.js';
import { ACCESS_LEVELS, ITEM_TYPES } from '../../database/models/library.js';
import { accessionWorkflow } from '../../workflows/accession.workflow.js';
import { diskUpload, cleanupFiles } from '../../services/upload.service.js';
import { sendObject } from '../../services/fileDelivery.js';
import { audit } from '../../services/audit.service.js';
import * as svc from './accessions.service.js';

const router = Router();
router.use(authenticate);

const READ = requireAnyPermission('accessions.create', 'accessions.approve');
const RECORD = requirePermission('accessions.create');
const optionalId = uuid
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));
const count = z.coerce
  .number()
  .int()
  .min(0)
  .max(1000000)
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));

const bodySchema = z
  .object({
    name: requiredText(255),
    kind: z.enum(BODY_KINDS),
    unitId: optionalId,
    contactPerson: optionalText(200),
    phone: optionalText(40),
    email: optionalText(320),
    address: optionalText(500),
    notes: optionalText(2000),
    active: z.boolean().optional(),
  })
  .strict();

const accessionFields = {
  title: requiredText(500),
  method: z.enum(ACCESSION_METHODS),
  depositingBodyId: optionalId,
  donorName: optionalText(255),
  contactPerson: optionalText(200),
  contactPhone: optionalText(40),
  receivedDate: isoDate,
  authority: optionalText(1000),
  extent: optionalText(500),
  quantity: count,
  dateRange: optionalText(60),
  physicalCondition: optionalText(4000),
  provenance: optionalText(4000),
  rightsStatement: optionalText(1000),
  accessConditions: optionalText(2000),
  unitId: optionalId,
  notes: optionalText(4000),
};

const lineSchema = z
  .object({
    id: uuid.optional(),
    description: requiredText(1000),
    boxNumber: optionalText(60),
    formerReference: optionalText(120),
    dateRange: optionalText(60),
    quantity: z.coerce.number().int().min(1).max(100000).default(1),
    condition: optionalText(255),
  })
  .strict();

/**
 * @openapi
 * /accessions/bodies:
 *   get: { tags: [Accessions], summary: The depositing bodies (items.read), responses: { 200: { description: List } } }
 *   post: { tags: [Accessions], summary: Add a depositing body (accessions.create), responses: { 201: { description: Body } } }
 */
router.get(
  '/bodies',
  requirePermission('items.read'),
  validate({ query: z.object({ all: z.enum(['true', 'false']).optional() }) }),
  async (req, res) => {
    res.json({ data: await svc.listBodies({ all: req.query.all === 'true' }) });
  },
);

/**
 * @openapi
 * /accessions/with-records:
 *   get: { tags: [Accessions], summary: "Accessions that have records (number and title only), for choosing one when filtering records or digitising (items.read)", responses: { 200: { description: List } } }
 */
router.get('/with-records', requirePermission('items.read'), async (req, res) => {
  res.json({ data: await svc.listAccessionsWithRecords() });
});

router.post('/bodies', RECORD, validate({ body: bodySchema }), async (req, res) => {
  res.status(201).json({ data: await svc.saveBody(null, req.body) });
});

router.patch('/bodies/:id', RECORD, validate({ params: idParams, body: bodySchema.partial() }), async (req, res) => {
  res.json({ data: await svc.saveBody(req.params.id, req.body) });
});

/**
 * @openapi
 * /accessions:
 *   get: { tags: [Accessions], summary: The accessions, with the number in each status, responses: { 200: { description: Paged } } }
 *   post: { tags: [Accessions], summary: Record a transfer, donation, deposit or purchase as a draft (accessions.create), responses: { 201: { description: Accession } } }
 */
router.get(
  '/',
  READ,
  validate({
    query: paginationSchema.extend({
      status: z.enum([...ACCESSION_STATUSES, 'open']).optional(),
      depositingBodyId: uuid.optional(),
    }),
  }),
  async (req, res) => {
    const result = await svc.listAccessions(req.query);
    res.json({
      data: result.rows,
      meta: {
        page: req.query.page,
        pageSize: req.query.pageSize,
        total: result.count,
        totalPages: Math.ceil(result.count / req.query.pageSize),
        statusCounts: result.statusCounts,
      },
    });
  },
);

router.post('/', RECORD, validate({ body: z.object(accessionFields).strict() }), async (req, res) => {
  const a = await svc.createAccession(req.body, req.user);
  res.status(201).json({ data: await svc.getAccession(a.id, req.user) });
});

/**
 * @openapi
 * /accessions/{id}:
 *   get: { tags: [Accessions], summary: One accession with its lines, documents, missing information and actions, responses: { 200: { description: Accession } } }
 *   patch: { tags: [Accessions], summary: Change a draft or queried accession (accessions.create), responses: { 200: { description: Accession } } }
 */
router.get('/:id', READ, validate({ params: idParams }), async (req, res) => {
  res.json({ data: await svc.getAccession(req.params.id, req.user) });
});

router.patch(
  '/:id',
  RECORD,
  validate({
    params: idParams,
    body: z
      .object({
        ...Object.fromEntries(Object.entries(accessionFields).map(([k, v]) => [k, v.optional()])),
        version: z.number().int().min(0),
      })
      .strict(),
  }),
  async (req, res) => {
    await svc.updateAccession(req.params.id, req.body);
    res.json({ data: await svc.getAccession(req.params.id, req.user) });
  },
);

router.put(
  '/:id/lines',
  RECORD,
  validate({ params: idParams, body: z.object({ lines: z.array(lineSchema).max(2000) }).strict() }),
  async (req, res) => {
    await svc.saveLines(req.params.id, req.body.lines);
    res.json({ data: await svc.getAccession(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /accessions/{id}/actions:
 *   post: { tags: [Accessions], summary: "Submit, recall, approve, query, reject or close an accession", responses: { 200: { description: Accession } } }
 */
router.post(
  '/:id/actions',
  READ,
  validate({
    params: idParams,
    body: z
      .object({
        action: z.enum(Object.keys(accessionWorkflow.transitions)),
        note: optionalText(2000),
        decisions: z
          .array(z.object({ lineId: uuid, status: z.enum(LINE_STATUSES.filter((s) => s !== 'pending')) }))
          .max(2000)
          .optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    await svc.transitionAccession(req.params.id, req.body, req.user);
    res.json({ data: await svc.getAccession(req.params.id, req.user) });
  },
);

router.post(
  '/:id/quarantine',
  READ,
  validate({
    params: idParams,
    body: z.object({ quarantine: z.boolean(), reason: optionalText(1000) }).strict(),
  }),
  async (req, res) => {
    await svc.setQuarantine(req.params.id, req.body, req.user);
    res.json({ data: await svc.getAccession(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /accessions/{id}/records:
 *   post: { tags: [Accessions], summary: Make records in a class from accepted lines (accessions.create and items.create), responses: { 201: { description: Records } } }
 */
router.post(
  '/:id/records',
  RECORD,
  requirePermission('items.create'),
  validate({
    params: idParams,
    body: z
      .object({
        lineIds: z.array(uuid).min(1).max(500),
        unitId: uuid,
        classId: optionalId,
        shelfId: optionalId,
        itemType: z.enum(ITEM_TYPES),
        accessLevel: z.enum(ACCESS_LEVELS).optional(),
        numbered: z.boolean().default(true),
        numberFrom: z.coerce.number().int().min(1).max(1000000).optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    const made = await svc.makeRecords(req.params.id, req.body, req.user);
    res.status(201).json({
      data: made.map((m) => ({ id: m.id, referenceCode: m.referenceCode, archivalReference: m.archivalReference })),
    });
  },
);

router.put(
  '/:id/lines/:lineId/record',
  RECORD,
  validate({ params: z.object({ id: uuid, lineId: uuid }), body: z.object({ itemId: uuid.nullable() }).strict() }),
  async (req, res) => {
    await svc.linkLine(req.params.id, req.params.lineId, req.body.itemId);
    res.json({ data: await svc.getAccession(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /accessions/{id}/documents:
 *   post: { tags: [Accessions], summary: Add supporting documents (accessions.create), responses: { 201: { description: Documents } } }
 */
router.post('/:id/documents', RECORD, diskUpload(50).array('files', 20), async (req, res) => {
  try {
    const params = idParams.safeParse(req.params);
    if (!params.success) throw notFound('Accession');
    const type = z
      .enum(DOCUMENT_TYPES)
      .optional()
      .safeParse(req.body.documentType || undefined);
    if (!req.files?.length) throw badRequest('Choose the documents to add');
    const docs = await svc.addDocuments(req.params.id, req.files, type.success ? type.data : null, req.user);
    res.status(201).json({ data: docs });
  } finally {
    await cleanupFiles(req.files || []);
  }
});

router.get(
  '/:id/documents/:docId',
  READ,
  validate({ params: z.object({ id: uuid, docId: uuid }) }),
  async (req, res) => {
    const doc = await svc.getDocument(req.params.id, req.params.docId);
    await audit({
      action: 'accession.document_downloaded',
      resourceType: 'Accession',
      resourceId: req.params.id,
      metadata: { documentId: doc.id },
    });
    await sendObject(
      req,
      res,
      { key: doc.storageKey, mediaType: doc.mediaType, filename: doc.originalFilename },
      { download: true, cache: 'private, no-store' },
    );
  },
);

router.delete(
  '/:id/documents/:docId',
  RECORD,
  validate({ params: z.object({ id: uuid, docId: uuid }) }),
  async (req, res) => {
    await svc.removeDocument(req.params.id, req.params.docId);
    res.status(204).end();
  },
);

/**
 * @openapi
 * /accessions/{id}/receipt:
 *   get: { tags: [Accessions], summary: What the printed acknowledgement of an approved accession shows, responses: { 200: { description: Receipt } } }
 */
router.get('/:id/receipt', READ, validate({ params: idParams }), async (req, res) => {
  res.json({ data: await svc.receipt(req.params.id) });
});

export default router;
