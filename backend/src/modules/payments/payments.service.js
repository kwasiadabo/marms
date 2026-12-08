/**
 * Payments received by the Cashier, in cash or by MoMo, with numbered receipts.
 *
 * A payment can be for a Searcher's Ticket or Temporary Visitor's Pass (which becomes usable when paid), for a copy,
 * certification or research request (which can be delivered once paid), or for anything else. The amount for a
 * ticket or request must be the amount due. A MoMo payment records the network, the payer's number and the
 * transaction ID, and the same transaction ID cannot be recorded twice. A payment is never deleted: a mistake is
 * voided with a reason, which puts the ticket or request back to unpaid.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { badRequest, conflict, notFound, validationError } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { nextReference } from '../../services/referenceCode.service.js';
import { notifyUsers } from '../../services/notification.service.js';
import { paymentWorkflow, paymentState, ticketWorkflow } from '../../workflows/searchroom.workflow.js';

const money = (n) => Math.round(Number(n || 0) * 100) / 100;

/**
 * Records a payment and issues its receipt.
 *
 * @param {object} data Payer (account or name), purpose, amount, method, MoMo details, and what it pays for
 *   (`refType` "ticket" or "request" and `refId`).
 * @param {object} cashier The Cashier.
 * @returns {Promise<object>} The payment.
 * @throws {AppError} 422 for missing MoMo details or a wrong amount, 409 for something already paid or a MoMo
 *   transaction already recorded.
 */
export async function recordPayment(data, cashier) {
  const amount = money(data.amount);
  if (!(amount > 0)) throw validationError([{ path: 'amount', message: 'Enter the amount received' }]);
  if (data.method === 'momo') {
    const problems = [];
    if (!data.momoNetwork) problems.push({ path: 'momoNetwork', message: 'Choose the MoMo network' });
    if (!data.momoReference?.trim()) problems.push({ path: 'momoReference', message: 'Enter the MoMo transaction ID' });
    if (problems.length) throw validationError(problems);
  }
  return sequelize.transaction(async (t) => {
    if (data.method === 'momo') {
      const dup = await models.Payment.findOne({
        where: { momoReference: data.momoReference.trim(), voidedAt: null },
        transaction: t,
      });
      if (dup) throw conflict(`This MoMo transaction is already recorded on receipt ${dup.receiptNumber}`);
    }
    let payerUserId = data.payerUserId || null;
    let payerName = data.payerName?.trim();
    let purpose = data.purpose || 'other';
    let description = data.description || null;
    let target = null;
    if (data.refType === 'ticket') {
      target = await models.SearcherTicket.findByPk(data.refId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!target) throw notFound('Ticket');
      if (!ticketWorkflow.can(target.status, 'paid')) throw conflict('This ticket or pass is not awaiting payment');
      if (money(target.fee) !== amount)
        throw validationError([
          { path: 'amount', message: `The fee for ${target.number} is GH¢${money(target.fee).toFixed(2)}` },
        ]);
      payerUserId = target.userId;
      purpose = target.kind === 'ticket' ? 'searcher_ticket' : 'visitor_pass';
      description =
        description ||
        `${target.kind === 'ticket' ? "Searcher's Ticket" : "Temporary Visitor's Pass"} ${target.number}`;
    }
    if (data.refType === 'request') {
      target = await models.Request.findByPk(data.refId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!target) throw notFound('Request');
      if (target.paidAt) throw conflict('This request has already been paid for');
      if (target.status !== 'approved' || target.quoteAmount === null)
        throw conflict('This request has no price yet: it must be approved first');
      if (money(target.quoteAmount) !== amount)
        throw validationError([
          {
            path: 'amount',
            message: `The amount due for ${target.referenceNumber} is GH¢${money(target.quoteAmount).toFixed(2)}`,
          },
        ]);
      payerUserId = target.requesterId;
      purpose = { copy: 'copies', certification: 'certification', research: 'research' }[target.type] || 'other';
      description = description || `Request ${target.referenceNumber}`;
    }
    if (payerUserId && !payerName) payerName = (await models.User.findByPk(payerUserId, { transaction: t }))?.fullName;
    if (!payerName) throw validationError([{ path: 'payerName', message: "Enter the payer's name" }]);

    const payment = await models.Payment.create(
      {
        receiptNumber: await nextReference('RCT', { transaction: t }),
        payerUserId,
        payerName,
        purpose,
        description,
        amount,
        method: data.method,
        momoNetwork: data.method === 'momo' ? data.momoNetwork : null,
        momoNumber: data.method === 'momo' ? data.momoNumber || null : null,
        momoReference: data.method === 'momo' ? data.momoReference.trim() : null,
        receivedById: cashier.id,
        receivedAt: new Date(),
        refType: data.refType || null,
        refId: data.refId || null,
        notes: data.notes || null,
      },
      { transaction: t },
    );
    if (data.refType === 'ticket')
      await target.update(
        { status: ticketWorkflow.next(target.status, 'paid'), paymentId: payment.id },
        { transaction: t },
      );
    if (data.refType === 'request')
      await target.update({ paymentId: payment.id, paidAt: new Date() }, { transaction: t });
    await audit(
      {
        action: 'payment.recorded',
        resourceType: 'Payment',
        resourceId: payment.id,
        after: {
          receiptNumber: payment.receiptNumber,
          amount,
          method: payment.method,
          purpose,
          refType: data.refType,
          refId: data.refId,
        },
      },
      { transaction: t },
    );
    if (payerUserId)
      await notifyUsers(
        [payerUserId],
        {
          eventType: 'payment.received',
          title: `Payment received: GH¢${amount.toFixed(2)}, receipt ${payment.receiptNumber}`,
          body: description || undefined,
          link: '/my',
          entityType: 'Payment',
          entityId: payment.id,
          email: false,
        },
        { transaction: t },
      );
    return payment;
  });
}

/**
 * Voids a payment recorded in error, with a reason. The ticket or request it paid for goes back to unpaid; a request
 * already delivered cannot have its payment voided.
 *
 * @param {string} id The payment.
 * @param {string} reason Why.
 * @param {object} user Who voids it ("payments.void").
 * @returns {Promise<object>}
 */
export async function voidPayment(id, reason, user) {
  if (!reason || reason.trim().length < 3) throw badRequest('Please give a reason');
  return sequelize.transaction(async (t) => {
    const p = await models.Payment.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!p) throw notFound('Payment');
    paymentWorkflow.assert(paymentState(p), 'void', 'This payment has already been voided');
    if (p.refType === 'request') {
      const r = await models.Request.findByPk(p.refId, { transaction: t, lock: t.LOCK.UPDATE });
      if (r?.status === 'completed') throw conflict('This request has been delivered; its payment cannot be voided');
      if (r) await r.update({ paymentId: null, paidAt: null }, { transaction: t });
    }
    if (p.refType === 'ticket') {
      const ticket = await models.SearcherTicket.findByPk(p.refId, { transaction: t, lock: t.LOCK.UPDATE });
      if (ticket && ticketWorkflow.can(ticket.status, 'payment_voided'))
        await ticket.update(
          { status: ticketWorkflow.next(ticket.status, 'payment_voided'), paymentId: null },
          { transaction: t },
        );
    }
    await p.update({ voidedAt: new Date(), voidedById: user.id, voidReason: reason }, { transaction: t });
    await audit(
      {
        action: 'payment.voided',
        resourceType: 'Payment',
        resourceId: p.id,
        before: { state: 'recorded' },
        after: { state: 'voided' },
        reason,
      },
      { transaction: t },
    );
    return p;
  });
}

/**
 * The takings for a day: every payment, and the totals by method and by purpose (voided payments listed but not
 * counted).
 *
 * @param {string} day YYYY-MM-DD.
 * @returns {Promise<{ day: string, payments: object[], total: number, byMethod: object, byPurpose: object }>}
 */
export async function takings(day) {
  const start = new Date(`${day}T00:00:00Z`);
  const payments = await models.Payment.findAll({
    where: { receivedAt: { [Op.gte]: start, [Op.lt]: new Date(start.getTime() + 86400_000) } },
    include: [{ model: models.User, as: 'receivedBy', attributes: ['id', 'fullName'] }],
    order: [['receivedAt', 'ASC']],
  });
  const counted = payments.filter((p) => !p.voidedAt);
  const sum = (list) => money(list.reduce((n, p) => n + Number(p.amount), 0));
  const group = (key) =>
    Object.fromEntries(
      [...new Set(counted.map((p) => p[key]))].map((k) => [k, sum(counted.filter((p) => p[key] === k))]),
    );
  return { day, payments, total: sum(counted), byMethod: group('method'), byPurpose: group('purpose') };
}
