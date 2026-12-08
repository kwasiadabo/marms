/**
 * HTTP routes for requests, mounted at /api/v1/requests.
 *
 * Members ("requests.make"):
 * - POST / makes a visit, copy or enquiry request; GET /mine lists their requests.
 * - POST /:id/cancel cancels one of their open requests.
 *
 * Staff ("requests.manage"):
 * - GET / lists all requests with filters and the number waiting per type.
 * - POST /:id/approve, /:id/decline and /:id/complete decide and close requests; POST /:id/deliver uploads the copy
 *   for a copy request and completes it.
 * - POST /:id/items/:itemId/issue and /:id/items/:itemId/return record items handed out and back in the reading room.
 *
 * Both: GET /:id shows a request, POST /:id/messages adds a message (staff may add internal notes) and GET /:id/copy
 * downloads a delivered copy.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid } from '../../validators/common.js';
import { badRequest, conflict, notFound } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { diskUpload, cleanupFiles } from '../../services/upload.service.js';
import { sendObject } from '../../services/fileDelivery.js';
import * as requests from './requests.service.js';
import {
  createRequestSchema,
  listRequestsQuery,
  approveSchema,
  declineSchema,
  completeSchema,
  messageSchema,
} from './requests.validators.js';

const router = Router();
router.use(authenticate);

/**
 * Sends a list of requests in the standard envelope.
 *
 * @param {import('express').Response} res The response.
 * @param {{ rows: object[], count: number, openCounts: object }} result The page.
 * @param {{ page: number, pageSize: number }} query Paging used.
 */
const sendPage = (res, { rows, count, openCounts }, { page, pageSize }) =>
  res.json({ data: rows, meta: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize), openCounts } });

/**
 * @openapi
 * /requests:
 *   get: { tags: [Requests], summary: All requests (requests.manage), responses: { 200: { description: Paged requests } } }
 *   post: { tags: [Requests], summary: Make a visit, copy or enquiry request (requests.make), responses: { 201: { description: Created } } }
 */
router.get('/', requirePermission('requests.manage'), validate({ query: listRequestsQuery }), async (req, res) => {
  sendPage(res, await requests.listRequests(req.query, req.user), req.query);
});

router.post('/', requirePermission('requests.make'), validate({ body: createRequestSchema }), async (req, res) => {
  const r = await requests.createRequest(req.body, req.user);
  res.status(201).json({ data: await requests.getRequestDetail(r.id, req.user) });
});

/**
 * @openapi
 * /requests/mine:
 *   get: { tags: [Requests], summary: The signed-in member's requests, responses: { 200: { description: Paged requests } } }
 */
router.get('/mine', requirePermission('requests.make'), validate({ query: listRequestsQuery }), async (req, res) => {
  sendPage(res, await requests.listRequests(req.query, req.user, { mine: true }), req.query);
});

/**
 * @openapi
 * /requests/{id}:
 *   get: { tags: [Requests], summary: A request (the requester or staff), responses: { 200: { description: Request } } }
 */
router.get(
  '/:id',
  requireAnyPermission('requests.make', 'requests.manage'),
  validate({ params: idParams }),
  async (req, res) => {
    res.json({ data: await requests.getRequestDetail(req.params.id, req.user) });
  },
);

/**
 * Registers a route that changes a request and answers with the updated request.
 *
 * @param {string} path Route path.
 * @param {string[]} perms Permissions, any one of which is enough.
 * @param {object} schema Body schema.
 * @param {(req: import('express').Request) => Promise<unknown>} fn What to do.
 */
const action = (path, perms, schema, fn) =>
  router.post(path, requireAnyPermission(...perms), validate({ params: idParams, body: schema }), async (req, res) => {
    await fn(req);
    res.json({ data: await requests.getRequestDetail(req.params.id, req.user) });
  });

action('/:id/cancel', ['requests.make'], z.object({}).passthrough(), (req) =>
  requests.cancelRequest(req.params.id, req.user),
);
action('/:id/approve', ['requests.manage'], approveSchema, async (req) => {
  const r = await requests.approveRequest(req.params.id, req.body, req.user);
  if (r.type === 'visit') await requests.queueVisitRecords(r.id, req.user);
  return r;
});
action('/:id/decline', ['requests.manage'], declineSchema, (req) =>
  requests.declineRequest(req.params.id, req.body, req.user),
);
action('/:id/complete', ['requests.manage'], completeSchema, (req) =>
  requests.completeRequest(req.params.id, req.body, req.user),
);
action('/:id/messages', ['requests.make', 'requests.manage'], messageSchema, (req) =>
  requests.addMessage(req.params.id, req.body, req.user),
);

/**
 * @openapi
 * /requests/{id}/deliver:
 *   post: { tags: [Requests], summary: Upload the copy for a copy request and complete it (requests.manage), responses: { 200: { description: Request } } }
 */
router.post('/:id/deliver', requirePermission('requests.manage'), diskUpload(200).single('file'), async (req, res) => {
  try {
    const params = idParams.safeParse(req.params);
    if (!params.success) throw notFound('Request');
    if (!req.file) throw badRequest('Choose the file to deliver');
    const body = completeSchema.parse({ response: req.body.response || undefined });
    await requests.deliverCopy(req.params.id, req.file, body, req.user);
    res.json({ data: await requests.getRequestDetail(req.params.id, req.user) });
  } finally {
    await cleanupFiles(req.file ? [req.file] : []);
  }
});

/**
 * @openapi
 * /requests/{id}/items/{itemId}/{step}:
 *   post: { tags: [Requests], summary: "Record an item issued or returned in the reading room (requests.manage)", responses: { 200: { description: Request } } }
 */
router.post(
  '/:id/items/:itemId/:step',
  requirePermission('requests.manage'),
  validate({ params: z.object({ id: uuid, itemId: uuid, step: z.enum(['issue', 'return']) }) }),
  async (req, res) => {
    await requests.issueOrReturn(req.params.id, req.params.itemId, req.params.step, req.user);
    res.json({ data: await requests.getRequestDetail(req.params.id, req.user) });
  },
);

/**
 * @openapi
 * /requests/{id}/copy:
 *   get: { tags: [Requests], summary: Download the delivered copy (the requester or staff), responses: { 200: { description: File } } }
 */
router.get(
  '/:id/copy',
  requireAnyPermission('requests.make', 'requests.manage'),
  validate({ params: idParams }),
  async (req, res) => {
    const r = await requests.getRequestOr404(req.params.id, req.user);
    if (!r.deliveredFileKey) throw conflict('No copy has been delivered for this request');
    await audit({ action: 'request.copy_downloaded', resourceType: 'Request', resourceId: r.id });
    await sendObject(
      req,
      res,
      { key: r.deliveredFileKey, mediaType: r.deliveredMediaType, filename: r.deliveredFilename },
      { download: true, cache: 'private, no-store' },
    );
  },
);

export default router;
