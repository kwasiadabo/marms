/**
 * HTTP routes for the search room, mounted at /api/v1/searchroom.
 *
 * For searchers (signed in):
 * - GET /me: their application, tickets and passes, and the records they have asked for.
 * - PUT /me/profile: apply to use the archives, or update the application ("requests.make").
 * - POST /me/productions: ask for a record to be produced on a day; DELETE /me/productions/:id cancels it.
 *
 * For staff:
 * - GET /searchers, GET /searchers/:userId: searchers and one searcher's record ("searchers.register",
 *   "searchers.approve" or "searchroom.desk").
 * - POST /searchers: register a walk-in searcher at the desk; PUT /searchers/:userId/profile: update their
 *   application ("searchers.register").
 * - POST /searchers/:userId/decision: approve, reject, suspend or reinstate ("searchers.approve").
 * - POST /searchers/:userId/tickets: issue a Searcher's Ticket or Temporary Visitor's Pass, to be paid for at the
 *   Cashier ("searchers.register"); POST /tickets/:id/cancel cancels one ("searchers.approve").
 * - GET /desk: the day's visitors' book, records waiting, records out and restricted records awaiting approval.
 * - POST /searchers/:userId/sign-in and POST /visits/:id/sign-out: the visitors' book ("searchroom.desk").
 * - POST /searchers/:userId/productions: ask for a record on a searcher's behalf; POST /productions/:id/issue,
 *   /return and /cancel, and /not-found when the record cannot be found in the repository ("searchroom.desk"); POST /productions/:id/decision approves or refuses a restricted record
 *   ("access.approve").
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { Op } from 'sequelize';
import { models } from '../../database/models/index.js';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid, optionalText, requiredText, isoDate, email } from '../../validators/common.js';
import { paginationSchema, pageParams, paged } from '../../utils/pagination.js';
import { containsPattern } from '../../utils/search.js';
import {
  SEARCHER_CATEGORIES,
  ID_TYPES,
  SEARCHER_STATUSES,
  TICKET_KINDS,
  CONDITIONS_AT_DESK,
} from '../../database/models/searchroom.js';
import * as svc from './searchroom.service.js';
import { notFoundAtDesk } from '../safeguarding/safeguarding.service.js';

const router = Router();
router.use(authenticate);

const STAFF = ['searchers.register', 'searchers.approve', 'searchroom.desk', 'access.approve'];
const userParams = z.object({ userId: uuid });
const profileBody = z
  .object({
    category: z.enum(SEARCHER_CATEGORIES),
    nationality: requiredText(120),
    idType: z.enum(ID_TYPES),
    idNumber: requiredText(120),
    institution: optionalText(255),
    phone: requiredText(40),
    address: optionalText(500),
    purpose: requiredText(2000),
  })
  .strict();
const productionBody = z.object({ itemId: uuid, forDate: isoDate, purpose: optionalText(1000) }).strict();
const deskBody = z.object({ condition: z.enum(CONDITIONS_AT_DESK).optional(), notes: optionalText(2000) }).strict();

/**
 * @openapi
 * /searchroom/me:
 *   get: { tags: [Search room], summary: The signed-in searcher's application, tickets and productions, responses: { 200: { description: Searcher } } }
 */
router.get('/me', async (req, res) => {
  res.json({ data: await svc.getSearcher(req.user.id) });
});

router.put('/me/profile', requirePermission('requests.make'), validate({ body: profileBody }), async (req, res) => {
  await svc.saveProfile(req.user.id, req.body, req.user);
  res.json({ data: await svc.getSearcher(req.user.id) });
});

router.post(
  '/me/productions',
  requirePermission('requests.make'),
  validate({ body: productionBody }),
  async (req, res) => {
    const { itemId, ...details } = req.body;
    res.status(201).json({ data: await svc.requestProduction(req.user.id, itemId, details, req.user) });
  },
);

router.delete('/me/productions/:id', validate({ params: idParams }), async (req, res) => {
  res.json({ data: await svc.cancelProduction(req.params.id, req.user) });
});

/**
 * @openapi
 * /searchroom/searchers:
 *   get: { tags: [Search room], summary: Searchers with their application status (search-room staff), responses: { 200: { description: Paged } } }
 *   post: { tags: [Search room], summary: Register a walk-in searcher at the desk (searchers.register), responses: { 201: { description: Searcher } } }
 */
router.get(
  '/searchers',
  requireAnyPermission(...STAFF),
  validate({ query: paginationSchema.extend({ status: z.enum(SEARCHER_STATUSES).optional() }) }),
  async (req, res) => {
    const where = {};
    if (req.query.q) {
      const like = { [Op.like]: containsPattern(req.query.q) };
      where[Op.or] = [
        { fullName: like },
        { email: like },
        { '$searcherProfile.idNumber$': like },
        { '$searcherProfile.phone$': like },
      ];
    }
    const result = await models.User.findAndCountAll({
      where,
      attributes: ['id', 'fullName', 'email', 'createdAt'],
      include: [
        {
          model: models.SearcherProfile,
          as: 'searcherProfile',
          required: true,
          where: req.query.status ? { status: req.query.status } : undefined,
        },
      ],
      ...pageParams(req.query),
      order: [['createdAt', 'DESC']],
      subQuery: false,
    });
    paged(res, result, req.query);
  },
);

router.post(
  '/searchers',
  requirePermission('searchers.register'),
  validate({ body: profileBody.extend({ fullName: requiredText(255), email: email.optional().or(z.literal('')) }) }),
  async (req, res) => {
    res.status(201).json({ data: await svc.registerWalkIn(req.body, req.user) });
  },
);

router.get('/searchers/:userId', requireAnyPermission(...STAFF), validate({ params: userParams }), async (req, res) => {
  res.json({ data: await svc.getSearcher(req.params.userId) });
});

router.put(
  '/searchers/:userId/profile',
  requirePermission('searchers.register'),
  validate({ params: userParams, body: profileBody }),
  async (req, res) => {
    await svc.saveProfile(req.params.userId, req.body, req.user);
    res.json({ data: await svc.getSearcher(req.params.userId) });
  },
);

router.post(
  '/searchers/:userId/decision',
  requirePermission('searchers.approve'),
  validate({
    params: userParams,
    body: z.object({ action: z.enum(['approve', 'reject', 'suspend', 'reinstate']), note: optionalText(1000) }),
  }),
  async (req, res) => {
    await svc.decideSearcher(req.params.userId, req.body.action, req.body.note, req.user);
    res.json({ data: await svc.getSearcher(req.params.userId) });
  },
);

router.post(
  '/searchers/:userId/tickets',
  requirePermission('searchers.register'),
  validate({ params: userParams, body: z.object({ kind: z.enum(TICKET_KINDS) }) }),
  async (req, res) => {
    res.status(201).json({ data: await svc.issueTicket(req.params.userId, req.body.kind, req.user) });
  },
);

router.post(
  '/tickets/:id/cancel',
  requirePermission('searchers.approve'),
  validate({ params: idParams, body: z.object({ reason: requiredText(1000) }) }),
  async (req, res) => {
    res.json({ data: await svc.cancelTicket(req.params.id, req.body.reason, req.user) });
  },
);

/**
 * @openapi
 * /searchroom/desk:
 *   get: { tags: [Search room], summary: The day's visitors' book and productions (searchroom.desk or access.approve), responses: { 200: { description: Desk } } }
 */
router.get(
  '/desk',
  requireAnyPermission('searchroom.desk', 'access.approve'),
  validate({ query: z.object({ day: isoDate }) }),
  async (req, res) => {
    res.json({ data: await svc.desk(req.query.day || undefined) });
  },
);

router.post(
  '/searchers/:userId/sign-in',
  requirePermission('searchroom.desk'),
  validate({ params: userParams, body: z.object({ seat: optionalText(40) }) }),
  async (req, res) => {
    res.status(201).json({ data: await svc.signIn(req.params.userId, req.body, req.user) });
  },
);

router.post(
  '/visits/:id/sign-out',
  requirePermission('searchroom.desk'),
  validate({ params: idParams }),
  async (req, res) => {
    res.json({ data: await svc.signOut(req.params.id, req.user) });
  },
);

router.post(
  '/searchers/:userId/productions',
  requirePermission('searchroom.desk'),
  validate({ params: userParams, body: productionBody }),
  async (req, res) => {
    const { itemId, ...details } = req.body;
    res.status(201).json({ data: await svc.requestProduction(req.params.userId, itemId, details, req.user) });
  },
);

router.post(
  '/productions/:id/decision',
  requirePermission('access.approve'),
  validate({ params: idParams, body: z.object({ action: z.enum(['approve', 'refuse']), reason: optionalText(1000) }) }),
  async (req, res) => {
    res.json({ data: await svc.decideProduction(req.params.id, req.body.action, req.body.reason, req.user) });
  },
);

router.post(
  '/productions/:id/issue',
  requirePermission('searchroom.desk'),
  validate({ params: idParams, body: deskBody }),
  async (req, res) => {
    res.json({ data: await svc.issueProduction(req.params.id, req.body, req.user) });
  },
);

router.post(
  '/productions/:id/return',
  requirePermission('searchroom.desk'),
  validate({ params: idParams, body: deskBody }),
  async (req, res) => {
    res.json({ data: await svc.returnProduction(req.params.id, req.body, req.user) });
  },
);

router.post(
  '/productions/:id/not-found',
  requirePermission('searchroom.desk'),
  validate({ params: idParams, body: z.object({ note: optionalText(2000) }) }),
  async (req, res) => {
    res.json({ data: await notFoundAtDesk(req.params.id, req.body.note, req.user) });
  },
);

router.post(
  '/productions/:id/cancel',
  requirePermission('searchroom.desk'),
  validate({ params: idParams }),
  async (req, res) => {
    res.json({ data: await svc.cancelProduction(req.params.id, req.user) });
  },
);

export default router;
