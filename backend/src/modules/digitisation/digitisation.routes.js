/**
 * HTTP routes for digitisation projects, batches and quality review, mounted at /api/v1/digitisation (ported from
 * UG-ARMS). Every route needs "digitisation.manage", "digitisation.capture" or "digitisation.qa".
 *
 * - GET /projects, POST /projects and GET /projects/:id list, propose and show projects; PATCH /projects/:id moves a
 *   project to another library unit ("digitisation.manage"); POST /projects/:id/status
 *   approves, activates, completes or cancels a project ("digitisation.manage").
 * - GET /quality-profiles and POST /quality-profiles list and add capture standards (resolution, colour, bit depth,
 *   formats).
 * - GET /operators lists the staff who can capture, for choosing a batch's operator.
 * - POST /projects/:id/batches plans a batch; PATCH /batches/:id changes its operator or settings before processing.
 * - GET /batches and GET /batches/:id list and show batches with their progress.
 * - POST /batches/:id/items adds library items to a batch; DELETE /entries/:id takes one out before capture.
 * - POST /batches/:id/transition moves a batch through capture, processing, quality review and completion.
 * - POST /entries/:id/captured records that an entry was captured or skipped ("digitisation.capture").
 * - POST /entries/:id/review records a quality review of an entry ("digitisation.qa").
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { Op } from 'sequelize';
import { models } from '../../database/models/index.js';
import { BATCH_STATUSES, PRIORITIES, QA_CHECKS, QA_OUTCOMES } from '../../database/models/digitisation.js';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid, isoDate, optionalText, requiredText } from '../../validators/common.js';
import { paginationSchema, pageParams, orderBy, paged } from '../../utils/pagination.js';
import { notFound } from '../../utils/errors.js';
import * as svc from './digitisation.service.js';
import { unitInclude } from '../units/units.service.js';

const router = Router();
router.use(authenticate, requireAnyPermission('digitisation.manage', 'digitisation.capture', 'digitisation.qa'));

const userAttrs = ['id', 'fullName'];
const ocrLanguage = z
  .string()
  .regex(/^[a-z_+]{3,40}$/, 'Use Tesseract language codes, for example eng or eng+fra')
  .optional();
const batchSettings = {
  operatorId: uuid.nullable().optional(),
  captureDevice: optionalText(255),
  resolutionDpi: z.number().int().min(72).max(4800).nullable().optional(),
  colourProfile: optionalText(80),
  bitDepth: z.number().int().min(1).max(64).nullable().optional(),
  fileNamingPattern: optionalText(255),
  ocrEnabled: z.boolean().optional(),
  ocrLanguage,
  notes: optionalText(20000),
};

/**
 * @openapi
 * /digitisation/projects:
 *   get: { tags: [Digitisation], summary: Digitisation projects with their batches, responses: { 200: { description: Paged } } }
 *   post: { tags: [Digitisation], summary: Propose a project (digitisation.manage), responses: { 201: { description: Created } } }
 */
router.get(
  '/projects',
  validate({ query: paginationSchema.extend({ status: z.string().max(200).optional(), unitId: uuid.optional() }) }),
  async (req, res) => {
    const where = {};
    if (req.query.status) where.status = req.query.status.split(',');
    if (req.query.unitId) where.unitId = req.query.unitId;
    if (req.query.q)
      where[Op.or] = [{ title: { [Op.like]: `%${req.query.q}%` } }, { code: { [Op.like]: `%${req.query.q}%` } }];
    paged(
      res,
      await models.DigitisationProject.findAndCountAll({
        where,
        ...pageParams(req.query),
        order: orderBy(req.query.sort, req.query.order, ['createdAt', 'title', 'status', 'targetDate', 'code']),
        include: [{ model: models.DigitisationBatch, as: 'batches', attributes: ['id', 'status'] }, unitInclude],
        distinct: true,
      }),
      req.query,
    );
  },
);

router.post(
  '/projects',
  requirePermission('digitisation.manage'),
  validate({
    body: z.object({
      title: z.string().trim().min(3).max(500),
      description: optionalText(20000),
      unitId: uuid.nullable().optional(),
      qualityProfileId: uuid.nullable().optional(),
      priority: z.enum(PRIORITIES).default('normal'),
      startDate: isoDate.nullable().optional(),
      targetDate: isoDate.nullable().optional(),
    }),
  }),
  async (req, res) => {
    res.status(201).json({ data: await svc.createProject(req.body, req.user) });
  },
);

/**
 * @openapi
 * /digitisation/projects/{id}:
 *   get: { tags: [Digitisation], summary: A project with its capture standard and batches, responses: { 200: { description: Project } } }
 */
router.get('/projects/:id', validate({ params: idParams }), async (req, res) => {
  const p = await models.DigitisationProject.findByPk(req.params.id, {
    include: [
      unitInclude,
      { model: models.QualityProfile, as: 'qualityProfile' },
      { model: models.User, as: 'approvedBy', attributes: userAttrs },
      { model: models.User, as: 'createdBy', attributes: userAttrs },
      {
        model: models.DigitisationBatch,
        as: 'batches',
        include: [{ model: models.User, as: 'operator', attributes: userAttrs }],
      },
    ],
    order: [[{ model: models.DigitisationBatch, as: 'batches' }, 'createdAt', 'ASC']],
  });
  if (!p) throw notFound('Project');
  const batches = [];
  for (const b of p.batches) batches.push({ ...b.get({ plain: true }), progress: await svc.progress(b.id) });
  res.json({
    data: { ...p.get({ plain: true }), batches, availableStatuses: await svc.projectStatusesFor(p, req.user) },
  });
});

/**
 * @openapi
 * /digitisation/projects/{id}:
 *   patch: { tags: [Digitisation], summary: Move a project to another library unit (digitisation.manage), responses: { 200: { description: Project } } }
 */
router.patch(
  '/projects/:id',
  requirePermission('digitisation.manage'),
  validate({ params: idParams, body: z.object({ unitId: uuid.nullable() }).strict() }),
  async (req, res) => {
    res.json({ data: await svc.updateProject(req.params.id, req.body) });
  },
);

/**
 * @openapi
 * /digitisation/projects/{id}/status:
 *   post: { tags: [Digitisation], summary: Approve, activate, complete or cancel a project (digitisation.manage), responses: { 200: { description: Project } } }
 */
router.post(
  '/projects/:id/status',
  requirePermission('digitisation.manage'),
  validate({
    params: idParams,
    body: z.object({ status: z.enum(['approved', 'active', 'completed', 'cancelled']), reason: optionalText(1000) }),
  }),
  async (req, res) => {
    res.json({ data: await svc.setProjectStatus(req.params.id, req.body.status, req.user, req.body.reason) });
  },
);

/**
 * @openapi
 * /digitisation/quality-profiles:
 *   get: { tags: [Digitisation], summary: Capture standards in use, responses: { 200: { description: List } } }
 *   post: { tags: [Digitisation], summary: Add a capture standard (digitisation.manage), responses: { 201: { description: Created } } }
 */
router.get('/quality-profiles', async (req, res) =>
  res.json({ data: await models.QualityProfile.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }) }),
);

router.post(
  '/quality-profiles',
  requirePermission('digitisation.manage'),
  validate({
    body: z.object({
      name: requiredText(200),
      materialType: requiredText(80),
      minResolutionDpi: z.number().int().min(72).max(4800),
      colourMode: optionalText(40),
      bitDepth: z.number().int().min(1).max(64).nullable().optional(),
      masterFormat: optionalText(40),
      accessFormat: optionalText(40),
      requiresColourTarget: z.boolean().optional(),
      notes: optionalText(2000),
    }),
  }),
  async (req, res) => {
    res.status(201).json({ data: await models.QualityProfile.create(req.body) });
  },
);

/**
 * @openapi
 * /digitisation/operators:
 *   get: { tags: [Digitisation], summary: Active staff who can capture, responses: { 200: { description: List } } }
 */
router.get('/operators', async (req, res) => {
  const users = await models.User.findAll({
    where: { status: 'active', userType: 'staff' },
    attributes: userAttrs,
    include: [
      {
        model: models.Role,
        as: 'roles',
        attributes: [],
        required: true,
        through: { attributes: [] },
        include: [
          {
            model: models.Permission,
            as: 'permissions',
            attributes: [],
            required: true,
            where: { code: 'digitisation.capture' },
            through: { attributes: [] },
          },
        ],
      },
    ],
    order: [['fullName', 'ASC']],
  });
  res.json({ data: users.map((u) => ({ id: u.id, fullName: u.fullName })) });
});

/**
 * @openapi
 * /digitisation/projects/{id}/batches:
 *   post: { tags: [Digitisation], summary: Plan a batch in an approved project (digitisation.manage), responses: { 201: { description: Created } } }
 */
router.post(
  '/projects/:id/batches',
  requirePermission('digitisation.manage'),
  validate({ params: idParams, body: z.object(batchSettings) }),
  async (req, res) => {
    res.status(201).json({ data: await svc.createBatch(req.params.id, req.body, req.user) });
  },
);

/**
 * @openapi
 * /digitisation/batches:
 *   get: { tags: [Digitisation], summary: Batches with their progress; mine=true for the user's own, responses: { 200: { description: Paged } } }
 */
router.get(
  '/batches',
  validate({
    query: paginationSchema.extend({
      status: z.string().max(200).optional(),
      mine: z.enum(['true', 'false']).optional(),
      projectId: uuid.optional(),
    }),
  }),
  async (req, res) => {
    const where = {};
    if (req.query.status) where.status = req.query.status.split(',').filter((s) => BATCH_STATUSES.includes(s));
    if (req.query.projectId) where.projectId = req.query.projectId;
    if (req.query.mine === 'true') where[Op.or] = [{ operatorId: req.user.id }, { qaReviewerId: req.user.id }];
    if (req.query.q) where.batchNumber = { [Op.like]: `%${req.query.q}%` };
    const result = await models.DigitisationBatch.findAndCountAll({
      where,
      ...pageParams(req.query),
      order: orderBy(req.query.sort, req.query.order, ['createdAt', 'batchNumber', 'status']),
      include: [
        { model: models.DigitisationProject, as: 'project', attributes: ['id', 'code', 'title'] },
        { model: models.User, as: 'operator', attributes: userAttrs },
      ],
    });
    const rows = [];
    for (const b of result.rows) rows.push({ ...b.get({ plain: true }), progress: await svc.progress(b.id) });
    paged(res, { rows, count: result.count }, req.query);
  },
);

/**
 * @openapi
 * /digitisation/batches/{id}:
 *   get: { tags: [Digitisation], summary: A batch with its entries, their scans, reviews, progress and available actions, responses: { 200: { description: Batch } } }
 *   patch: { tags: [Digitisation], summary: Change the operator or capture settings before processing (digitisation.manage), responses: { 200: { description: Batch } } }
 */
router.get('/batches/:id', validate({ params: idParams }), async (req, res) => {
  const b = await models.DigitisationBatch.findByPk(req.params.id, {
    include: [
      {
        model: models.DigitisationProject,
        as: 'project',
        include: [{ model: models.QualityProfile, as: 'qualityProfile' }],
      },
      { model: models.User, as: 'operator', attributes: userAttrs },
      { model: models.User, as: 'qaReviewer', attributes: userAttrs },
      {
        model: models.DigitisationItem,
        as: 'items',
        include: [
          {
            model: models.Item,
            as: 'item',
            attributes: ['id', 'referenceCode', 'title', 'status', 'itemType'],
            include: [
              {
                model: models.ItemFile,
                as: 'files',
                where: { deletedAt: null },
                required: false,
                attributes: [
                  'id',
                  'sequence',
                  'label',
                  'originalFilename',
                  'mediaType',
                  'status',
                  'malwareStatus',
                  'ocrStatus',
                  'qaStatus',
                  'pageCount',
                  'width',
                  'height',
                  'thumbnailKey',
                  'processingError',
                ],
              },
            ],
          },
        ],
      },
      {
        model: models.QualityAssuranceReview,
        as: 'reviews',
        include: [{ model: models.User, as: 'reviewer', attributes: userAttrs }],
      },
    ],
    order: [
      [{ model: models.DigitisationItem, as: 'items' }, 'sequence', 'ASC'],
      [{ model: models.QualityAssuranceReview, as: 'reviews' }, 'createdAt', 'DESC'],
    ],
  });
  if (!b) throw notFound('Batch');
  const plain = b.get({ plain: true });
  for (const e of plain.items)
    if (e.item?.files)
      e.item.files = e.item.files
        .sort((x, y) => x.sequence - y.sequence)
        .map(({ thumbnailKey, ...f }) => ({ ...f, hasThumbnail: Boolean(thumbnailKey) }));
  const audits = await models.AuditEvent.findAll({
    where: { resourceType: 'DigitisationBatch', resourceId: b.id },
    attributes: ['seq', 'action', 'occurredAt', 'reason', 'before', 'after', 'actorLabel'],
    include: [{ model: models.User, as: 'actor', attributes: userAttrs }],
    order: [['seq', 'DESC']],
    limit: 200,
  });
  res.json({
    data: {
      ...plain,
      progress: await svc.progress(b.id),
      history: audits,
      availableActions: svc.actionsFor(b, req.user),
    },
  });
});

router.patch(
  '/batches/:id',
  requirePermission('digitisation.manage'),
  validate({ params: idParams, body: z.object(batchSettings) }),
  async (req, res) => {
    res.json({ data: await svc.updateBatch(req.params.id, req.body, req.user) });
  },
);

/**
 * @openapi
 * /digitisation/batches/{id}/items:
 *   post: { tags: [Digitisation], summary: Add library items to a batch, responses: { 201: { description: Created } } }
 */
router.post(
  '/batches/:id/items',
  requireAnyPermission('digitisation.manage', 'digitisation.capture'),
  validate({
    params: idParams,
    body: z.object({
      items: z
        .array(
          z.object({
            itemId: uuid,
            expectedPages: z.number().int().min(0).max(100000).nullable().optional(),
            notes: optionalText(2000),
          }),
        )
        .min(1)
        .max(500),
    }),
  }),
  async (req, res) => {
    res.status(201).json({ data: await svc.addItems(req.params.id, req.body.items, req.user) });
  },
);

/**
 * @openapi
 * /digitisation/batches/{id}/items/from-accession:
 *   post: { tags: [Digitisation], summary: "Add an accession's records that are ready to a batch; the rest are listed with the reason", responses: { 200: { description: Added and skipped records } } }
 */
router.post(
  '/batches/:id/items/from-accession',
  requireAnyPermission('digitisation.manage', 'digitisation.capture'),
  validate({ params: idParams, body: z.object({ accessionId: uuid }) }),
  async (req, res) => {
    res.json({ data: await svc.addAccessionRecords(req.params.id, req.body.accessionId, req.user) });
  },
);

/**
 * @openapi
 * /digitisation/entries/{id}:
 *   delete: { tags: [Digitisation], summary: Take an item out of a batch before capture starts, responses: { 204: { description: Removed } } }
 */
router.delete(
  '/entries/:id',
  requireAnyPermission('digitisation.manage', 'digitisation.capture'),
  validate({ params: idParams }),
  async (req, res) => {
    await svc.removeItem(req.params.id, req.user);
    res.status(204).end();
  },
);

/**
 * @openapi
 * /digitisation/batches/{id}/transition:
 *   post: { tags: [Digitisation], summary: Take a workflow action on a batch, responses: { 200: { description: Batch } } }
 */
router.post(
  '/batches/:id/transition',
  validate({
    params: idParams,
    body: z.object({ action: z.enum(svc.BATCH_ACTION_NAMES), reason: optionalText(4000) }),
  }),
  async (req, res) => {
    const b = await svc.transitionBatch(req.params.id, req.body, req.user);
    res.json({ data: { id: b.id, status: b.status } });
  },
);

/**
 * @openapi
 * /digitisation/entries/{id}/captured:
 *   post: { tags: [Digitisation], summary: Record that an item was captured or skipped (digitisation.capture), responses: { 200: { description: Entry } } }
 */
router.post(
  '/entries/:id/captured',
  requireAnyPermission('digitisation.capture', 'digitisation.manage'),
  validate({
    params: idParams,
    body: z.object({
      capturedPages: z.number().int().min(0).max(100000).optional(),
      notes: optionalText(2000),
      skip: z.boolean().default(false),
    }),
  }),
  async (req, res) => {
    res.json({ data: await svc.markCaptured(req.params.id, req.body, req.user) });
  },
);

/**
 * @openapi
 * /digitisation/entries/{id}/review:
 *   post: { tags: [Digitisation], summary: Record a quality review of an item (digitisation.qa), responses: { 200: { description: Entry } } }
 */
router.post(
  '/entries/:id/review',
  requireAnyPermission('digitisation.qa', 'digitisation.manage'),
  validate({
    params: idParams,
    body: z.object({
      outcome: z.enum(QA_OUTCOMES),
      fileId: uuid.optional(),
      comments: optionalText(4000),
      checks: z.object(Object.fromEntries(QA_CHECKS.map((c) => [c, z.boolean().optional()]))).default({}),
    }),
  }),
  async (req, res) => {
    res.json({ data: await svc.reviewItem(req.params.id, req.body, req.user) });
  },
);

export default router;
