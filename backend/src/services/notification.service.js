/**
 * In-app notifications and notification emails.
 *
 * Each user's delivery preferences are respected per event type. Emails are sent in the background once the change
 * they describe has been saved (after the database transaction commits), so a slow or unavailable mail server never
 * delays or breaks the request. A failed email is retried twice more, a minute apart, and the outcome is recorded on
 * the in-app notification.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models } from '../database/models/index.js';
import { env, isTest } from '../config/env.js';
import { logger } from '../config/logger.js';
import { sendMail } from './mail.service.js';
import { emailTransition } from '../workflows/notification.workflow.js';

export const EVENT_TYPES = [
  'item.sent_to_digitisation',
  'item.digitisation_completed',
  'item.awaiting_approval',
  'item.approved',
  'item.returned',
  'digitisation.project',
  'digitisation.assigned',
  'digitisation.qa_ready',
  'digitisation.rework',
  'ocr.completed',
  'request.submitted',
  'request.updated',
  'request.message',
  'searcher.applied',
  'searcher.decided',
  'production.approval',
  'production.decided',
  'production.damaged',
  'payment.received',
  'missing.reported',
  'stocktake.completed',
  'searchroom.still_out',
  'accession.submitted',
  'accession.decided',
  'av.assigned',
  'av.review_ready',
  'av.returned',
  'av.approved',
  'system.alert',
];

const RETRY_DELAYS_MS = [60_000, 60_000];

/**
 * Sends an email in the background, retrying after a failure, and records the result on a notification if given.
 * In the automated tests nothing is sent.
 *
 * @param {{ to: string, subject: string, body?: string, actionUrl?: string, actionLabel?: string }} message Email.
 * @param {string} [notificationId] Notification whose email status is updated.
 */
function deliverLater(message, notificationId) {
  if (isTest) return;

  /**
   * Makes one delivery attempt and schedules the next one after a failure.
   *
   * @param {number} n Zero-based attempt number.
   * @returns {Promise<void>}
   */
  const attempt = async (n) => {
    try {
      await sendMail(message);
      if (notificationId) {
        const { where, set } = emailTransition('sent');
        await models.Notification.update(set, { where: { id: notificationId, ...where } });
      }
    } catch (err) {
      if (n < RETRY_DELAYS_MS.length) {
        setTimeout(() => attempt(n + 1), RETRY_DELAYS_MS[n]).unref();
        return;
      }
      logger.error({ err: err.message, to: message.to }, 'Email could not be delivered');
      if (notificationId) {
        const { where, set } = emailTransition('failed');
        await models.Notification.update(set, { where: { id: notificationId, ...where } }).catch(() => {});
      }
    }
  };
  setImmediate(() => attempt(0));
}

/**
 * Runs a function after the transaction commits, or straight away when there is no transaction.
 *
 * @param {import('sequelize').Transaction|undefined} transaction The caller's transaction.
 * @param {() => void} fn What to run.
 */
function afterCommit(transaction, fn) {
  if (transaction) transaction.afterCommit(fn);
  else fn();
}

/**
 * Reads how a user wants to be told about one type of event. Without a stored preference, both in-app and email
 * notifications are enabled.
 *
 * @param {string} userId Identifier of the user.
 * @param {string} eventType Event type, for example "item.awaiting_approval".
 * @param {import('sequelize').Transaction} [transaction]
 * @returns {Promise<{ inApp: boolean, email: boolean }>}
 */
async function deliveryPreference(userId, eventType, transaction) {
  const pref = await models.NotificationPreference.findOne({ where: { userId, eventType }, transaction });
  return { inApp: pref ? pref.inApp : true, email: pref ? pref.email : true };
}

/**
 * Notifies the given users about an event.
 *
 * Only active accounts are notified, each user at most once. An in-app notification is created and an email is sent
 * to each user according to their preferences. Pass the caller's transaction so nothing is created or sent unless
 * the change the notification describes is committed.
 *
 * @param {Array<string|null|undefined>} userIds Users to notify; empty values and duplicates are ignored.
 * @param {{ eventType: string, title: string, body?: string, link?: string, entityType?: string, entityId?: string,
 *   email?: boolean }} payload The notification; `link` is a path within the application.
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 * @returns {Promise<void>}
 */
export async function notifyUsers(
  userIds,
  { eventType, title, body, link, entityType, entityId, email = true },
  { transaction } = {},
) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return;
  const users = await models.User.findAll({
    where: { id: unique, status: 'active' },
    attributes: ['id', 'email', 'fullName'],
    transaction,
  });
  for (const u of users) {
    const pref = await deliveryPreference(u.id, eventType, transaction);
    const sendEmail = email && pref.email;
    let notificationId;
    if (pref.inApp) {
      const n = await models.Notification.create(
        {
          userId: u.id,
          eventType,
          title,
          body,
          link,
          entityType,
          entityId: entityId ? String(entityId) : null,
          emailStatus: sendEmail ? 'pending' : 'not_required',
        },
        { transaction },
      );
      notificationId = n.id;
    }
    if (sendEmail) {
      const message = {
        to: u.email,
        subject: title,
        body: body || title,
        actionUrl: link ? `${env.PUBLIC_APP_URL}${link}` : undefined,
        actionLabel: 'Open',
      };
      afterCommit(transaction, () => deliverLater(message, notificationId));
    }
  }
}

/**
 * Notifies every active user who holds at least one of the given permissions, for example everyone who can approve
 * items.
 *
 * @param {string[]} permissionCodes Permission codes.
 * @param {object} payload The notification, as for `notifyUsers`.
 * @param {{ transaction?: import('sequelize').Transaction, except?: string }} [opts] `except` leaves out one user,
 *   usually the person who caused the event.
 * @returns {Promise<void>}
 */
export async function notifyPermissionHolders(permissionCodes, payload, opts = {}) {
  const users = await models.User.findAll({
    where: { status: 'active', userType: 'staff' },
    attributes: ['id'],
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
            where: { code: { [Op.in]: permissionCodes } },
            through: { attributes: [] },
          },
        ],
      },
    ],
    transaction: opts.transaction,
  });
  return notifyUsers(
    users.map((u) => u.id).filter((id) => id !== opts.except),
    payload,
    opts,
  );
}

/**
 * Sends an email to an address that may not belong to an active account, such as a new member verifying their
 * address. With a transaction, the email is sent only once it commits.
 *
 * @param {string} to Recipient email address.
 * @param {{ subject: string, body: string, actionUrl?: string, actionLabel?: string }} message Content of the
 *   email.
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 * @returns {Promise<void>}
 */
export async function notifyEmailOnly(to, { subject, body, actionUrl, actionLabel }, { transaction } = {}) {
  afterCommit(transaction, () => deliverLater({ to, subject, body, actionUrl, actionLabel }));
}

/**
 * Notifies every active staff member who holds one of the given roles, for example all Digitisation Officers.
 *
 * @param {string[]} roleCodes Role codes.
 * @param {object} payload The notification, as for `notifyUsers`.
 * @param {{ transaction?: import('sequelize').Transaction, except?: string }} [opts] `except` leaves out one user.
 * @returns {Promise<void>}
 */
export async function notifyRoleHolders(roleCodes, payload, opts = {}) {
  const users = await models.User.findAll({
    where: { status: 'active', userType: 'staff' },
    attributes: ['id'],
    include: [
      {
        model: models.Role,
        as: 'roles',
        attributes: [],
        required: true,
        where: { code: { [Op.in]: roleCodes } },
        through: { attributes: [] },
      },
    ],
    transaction: opts.transaction,
  });
  return notifyUsers(
    users.map((u) => u.id).filter((id) => id !== opts.except),
    payload,
    opts,
  );
}
