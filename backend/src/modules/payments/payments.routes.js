/**
 * HTTP routes for payments, mounted at /api/v1/payments.
 *
 * - GET /due lists what is waiting to be paid: tickets and passes issued, and copy, certification and research
 *   requests priced ("payments.receive").
 * - POST / records a cash or MoMo payment and issues its receipt ("payments.receive").
 * - GET /takings?day= gives a day's payments and totals by method and purpose ("payments.report" or
 *   "payments.receive").
 * - GET /:id shows a receipt, to the Cashier, to those who see payments, and to the person who paid.
 * - POST /:id/void voids a payment recorded in error, with a reason ("payments.void").
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { Op } from 'sequelize';
import { models } from '../../database/models/index.js';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, uuid, optionalText, requiredText, isoDate } from '../../validators/common.js';
import { forbidden, notFound } from '../../utils/errors.js';
import { getSetting } from '../../services/settings.service.js';
import { PAYMENT_PURPOSES, PAYMENT_METHODS, MOMO_NETWORKS } from '../../database/models/searchroom.js';
import * as svc from './payments.service.js';

const router = Router();
router.use(authenticate);

/**
 * @openapi
 * /payments/due:
 *   get: { tags: [Payments], summary: Tickets, passes and requests waiting to be paid (payments.receive), responses: { 200: { description: Due } } }
 */
router.get('/due', requirePermission('payments.receive'), async (req, res) => {
  const user = { model: models.User, as: 'user', attributes: ['id', 'fullName', 'email'] };
  const [tickets, requests] = await Promise.all([
    models.SearcherTicket.findAll({
      where: { status: 'awaiting_payment' },
      include: [user],
      order: [['createdAt', 'ASC']],
    }),
    models.Request.findAll({
      where: { status: 'approved', paidAt: null, quoteAmount: { [Op.gt]: 0 } },
      attributes: ['id', 'referenceNumber', 'type', 'quoteAmount', 'quoteNote', 'requesterId', 'decidedAt'],
      include: [{ model: models.User, as: 'requester', attributes: ['id', 'fullName', 'email'] }],
      order: [['decidedAt', 'ASC']],
    }),
  ]);
  res.json({ data: { tickets, requests, fees: await getSetting('fees.schedule') } });
});

/**
 * @openapi
 * /payments:
 *   post: { tags: [Payments], summary: Record a cash or MoMo payment and issue its receipt (payments.receive), responses: { 201: { description: Payment } } }
 */
router.post(
  '/',
  requirePermission('payments.receive'),
  validate({
    body: z
      .object({
        refType: z.enum(['ticket', 'request']).optional(),
        refId: uuid.optional(),
        payerUserId: uuid.optional(),
        payerName: optionalText(255),
        purpose: z.enum(PAYMENT_PURPOSES).optional(),
        description: optionalText(1000),
        amount: z.coerce.number().positive().max(1_000_000),
        method: z.enum(PAYMENT_METHODS),
        momoNetwork: z.enum(MOMO_NETWORKS).optional(),
        momoNumber: optionalText(30),
        momoReference: optionalText(80),
        notes: optionalText(4000),
      })
      .strict()
      .refine((v) => !v.refType || v.refId, { message: 'Say what the payment is for', path: ['refId'] }),
  }),
  async (req, res) => {
    res.status(201).json({ data: await svc.recordPayment(req.body, req.user) });
  },
);

router.get(
  '/takings',
  requireAnyPermission('payments.report', 'payments.receive'),
  validate({ query: z.object({ day: isoDate }) }),
  async (req, res) => {
    res.json({ data: await svc.takings(req.query.day || new Date().toISOString().slice(0, 10)) });
  },
);

/**
 * @openapi
 * /payments/{id}:
 *   get: { tags: [Payments], summary: A receipt, responses: { 200: { description: Payment } } }
 */
router.get('/:id', validate({ params: idParams }), async (req, res) => {
  const p = await models.Payment.findByPk(req.params.id, {
    include: [
      { model: models.User, as: 'receivedBy', attributes: ['id', 'fullName'] },
      { model: models.User, as: 'voidedBy', attributes: ['id', 'fullName'] },
    ],
  });
  if (!p) throw notFound('Payment');
  const staff = ['payments.receive', 'payments.report', 'payments.void'].some((x) => req.user.permissions.has(x));
  if (!staff && p.payerUserId !== req.user.id) throw forbidden();
  res.json({ data: p });
});

router.post(
  '/:id/void',
  requirePermission('payments.void'),
  validate({ params: idParams, body: z.object({ reason: requiredText(1000) }) }),
  async (req, res) => {
    res.json({ data: await svc.voidPayment(req.params.id, req.body.reason, req.user) });
  },
);

export default router;
