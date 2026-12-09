/**
 * HTTP routes for user administration, mounted at /api/v1/users. Requires "users.manage".
 *
 * - GET /directory lists active staff for pickers; GET / searches users; GET /:id shows one with roles and recent
 *   sign-ins.
 * - POST / creates an active user with a random temporary password, returned once in the response (never stored
 *   readably, never emailed); the person must change it at first sign-in. PATCH /:id updates details and roles;
 *   changes to sensitive roles are flagged in the audit trail.
 * - POST /:id/activate, POST /:id/suspend and POST /:id/deactivate change the account status; administrators cannot
 *   change their own.
 * - POST /:id/reset-password issues a new temporary password (also unlocking the account and signing it out
 *   everywhere); POST /:id/revoke-sessions signs the user out everywhere; POST /:id/resend-invitation re-sends the
 *   activation link of an emailed invitation not yet accepted; POST /:id/unlock clears a sign-in lockout.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, email, uuid } from '../../validators/common.js';
import { paginationSchema, pageParams, orderBy, paged } from '../../utils/pagination.js';
import { notFound, conflict, badRequest, forbidden } from '../../utils/errors.js';
import { audit, diff } from '../../services/audit.service.js';
import { revokeAllSessions, sendActivation, hashPassword, generateTemporaryPassword } from '../auth/auth.service.js';
import { USER_STATUSES } from '../../database/models/identity.js';
import { accountWorkflow } from '../../workflows/account.workflow.js';

const router = Router();

/**
 * @openapi
 * /users/directory:
 *   get: { tags: [Users], summary: Minimal staff directory (id, name, email) for assignment pickers. Optional permission filter., responses: { 200: { description: Users } } }
 */
router.get(
  '/directory',
  authenticate,
  validate({ query: z.object({ q: z.string().max(100).optional(), permission: z.string().max(80).optional() }) }),
  async (req, res) => {
    if (!['items.read', 'requests.manage', 'users.manage'].some((p) => req.user.permissions.has(p))) throw forbidden();
    const where = { status: 'active', userType: 'staff' };
    if (req.query.q)
      where[Op.or] = [{ fullName: { [Op.like]: `%${req.query.q}%` } }, { email: { [Op.like]: `%${req.query.q}%` } }];
    const include = req.query.permission
      ? [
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
                where: { code: req.query.permission },
                through: { attributes: [] },
              },
            ],
          },
        ]
      : [];
    const rows = await models.User.findAll({
      where,
      include,
      attributes: ['id', 'fullName', 'email'],
      order: [['fullName', 'ASC']],
      limit: 20,
      subQuery: false,
    });
    res.json({ data: rows });
  },
);

router.use(authenticate, requirePermission('users.manage'));

const userInclude = [
  { model: models.Role, as: 'roles', attributes: ['id', 'code', 'name'], through: { attributes: ['expiresAt'] } },
];

const userBody = z.object({
  email,
  fullName: z.string().trim().min(2).max(200),
  userType: z.enum(['staff', 'member']).default('staff'),
  affiliation: z.string().trim().max(255).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  accountExpiresAt: z
    .string()
    .datetime({ offset: true })
    .optional()
    .nullable()
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .nullable(),
  roleIds: z.array(uuid).max(20).default([]),
});

/**
 * @openapi
 * /users:
 *   get:
 *     tags: [Users]
 *     summary: List users (users.manage)
 *     parameters: [{ in: query, name: q, schema: { type: string } }, { in: query, name: status, schema: { type: string } }, { in: query, name: roleId, schema: { type: string } }, { in: query, name: page, schema: { type: integer } }]
 *     responses: { 200: { description: Paged users } }
 *   post: { tags: [Users], summary: Create an active user with a temporary password (returned once), responses: { 201: { description: Created } } }
 */
router.get(
  '/',
  validate({
    query: paginationSchema.extend({
      status: z.enum(USER_STATUSES).optional(),
      roleId: uuid.optional(),
      userType: z.enum(['staff', 'member']).optional(),
    }),
  }),
  async (req, res) => {
    const { q, status, roleId, userType } = req.query;
    const where = {};
    if (q) where[Op.or] = [{ email: { [Op.like]: `%${q}%` } }, { fullName: { [Op.like]: `%${q}%` } }];
    if (status) where.status = status;
    if (userType) where.userType = userType;
    const include = userInclude.map((i) =>
      i.as === 'roles' && roleId ? { ...i, where: { id: roleId }, required: true } : i,
    );
    const result = await models.User.findAndCountAll({
      where,
      include,
      distinct: true,
      ...pageParams(req.query),
      order: orderBy(req.query.sort, req.query.order, ['email', 'fullName', 'createdAt', 'lastLoginAt', 'status']),
    });
    paged(res, result, req.query);
  },
);

router.post('/', validate({ body: userBody }), async (req, res) => {
  const { roleIds, ...data } = req.body;
  if (await models.User.findOne({ where: { email: data.email } }))
    throw conflict('A user with this email already exists');
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  const user = await sequelize.transaction(async (t) => {
    const u = await models.User.create(
      { ...data, status: 'active', emailVerifiedAt: new Date(), passwordHash, mustChangePassword: true },
      { transaction: t },
    );
    for (const roleId of roleIds)
      await models.UserRole.create({ userId: u.id, roleId, assignedById: req.user.id }, { transaction: t });
    await audit(
      { action: 'user.create', resourceType: 'User', resourceId: u.id, after: { ...data, roleIds } },
      { transaction: t },
    );
    return u;
  });
  // Shown to the administrator once, to pass on in person; only its hash is kept.
  res.status(201).json({ data: await models.User.findByPk(user.id, { include: userInclude }), temporaryPassword });
});

router.get('/:id', validate({ params: idParams }), async (req, res) => {
  const user = await models.User.findByPk(req.params.id, { include: userInclude });
  if (!user) throw notFound('User');
  const recentLogins = await models.LoginAttempt.findAll({
    where: { userId: user.id },
    order: [['createdAt', 'DESC']],
    limit: 10,
  });
  const sessions = await models.UserSession.count({
    where: { userId: user.id, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
  });
  res.json({
    data: {
      ...user.get({ plain: true }),
      recentLogins,
      activeSessions: sessions,
      // Status changes an administrator may make now (never on their own account).
      availableActions: user.id === req.user.id ? [] : accountWorkflow.actions(user.status),
    },
  });
});

router.patch(
  '/:id',
  validate({ params: idParams, body: userBody.partial().omit({ email: true }) }),
  async (req, res) => {
    const { roleIds, ...data } = req.body;
    const user = await models.User.findByPk(req.params.id, { include: userInclude });
    if (!user) throw notFound('User');
    await sequelize.transaction(async (t) => {
      const before = user.get({ plain: true });
      await user.update(data, { transaction: t });
      if (roleIds) {
        if (user.id === req.user.id) throw forbidden('You cannot change your own roles');
        const current = before.roles.map((r) => r.id);
        const removed = current.filter((id) => !roleIds.includes(id));
        const added = roleIds.filter((id) => !current.includes(id));
        if (removed.length)
          await models.UserRole.destroy({ where: { userId: user.id, roleId: removed }, transaction: t });
        for (const roleId of added)
          await models.UserRole.create({ userId: user.id, roleId, assignedById: req.user.id }, { transaction: t });
        if (removed.length || added.length) {
          await audit(
            {
              action: 'user.roles_changed',
              resourceType: 'User',
              resourceId: user.id,
              before: { roleIds: current },
              after: { roleIds },
              sensitive: true,
            },
            { transaction: t },
          );
          if (removed.length) await revokeAllSessions(user.id, 'roles_changed', t);
        }
      }
      const d = diff(before, user);
      if (d.fields.length)
        await audit(
          { action: 'user.update', resourceType: 'User', resourceId: user.id, before: d.before, after: d.after },
          { transaction: t },
        );
    });
    res.json({ data: await models.User.findByPk(user.id, { include: userInclude }) });
  },
);

/**
 * Creates a route handler that sets a user's account status.
 *
 * Administrators cannot change their own status, and the account workflow decides which changes are possible: a
 * pending account is not activated this way (reset its password instead, which activates it),
 * only an active account can be suspended, and a deactivated one can only be reactivated. The lockout is cleared,
 * the deactivation time and reason are recorded (and cleared on reactivation), and every session is revoked when the
 * account becomes anything other than active. The change is audited with the reason.
 *
 * @param {'activate'|'suspend'|'deactivate'} action The account workflow action, also used in the audit action.
 * @returns {import('express').RequestHandler}
 */
const WHY_NOT = {
  activate: (s) =>
    s === 'pending'
      ? 'This account has not been activated yet. Use Reset password to give it a temporary password.'
      : 'This account is already active.',
  suspend: (s) => `Only an active account can be suspended; this one is ${s}.`,
  deactivate: () => 'This account is already deactivated.',
};
const statusChange = (action) => async (req, res) => {
  const user = await models.User.findByPk(req.params.id);
  if (!user) throw notFound('User');
  if (user.id === req.user.id) throw forbidden('You cannot change the status of your own account');
  accountWorkflow.assert(user.status, action, WHY_NOT[action](user.status));
  const status = accountWorkflow.next(user.status, action);
  await sequelize.transaction(async (t) => {
    const before = user.status;
    await user.update(
      {
        status,
        deactivatedAt: status === 'deactivated' ? new Date() : null,
        deactivationReason: status === 'active' ? null : (req.body.reason ?? null),
        lockedUntil: null,
        failedLoginCount: 0,
      },
      { transaction: t },
    );
    if (status !== 'active') await revokeAllSessions(user.id, `account_${status}`, t);
    await audit(
      {
        action: `user.${action}`,
        resourceType: 'User',
        resourceId: user.id,
        before: { status: before },
        after: { status },
        reason: req.body.reason,
      },
      { transaction: t },
    );
  });
  res.json({ data: { id: user.id, status } });
};
const reasonBody = z.object({ reason: z.string().trim().max(500).optional() });
router.post('/:id/activate', validate({ params: idParams, body: reasonBody }), statusChange('activate'));
router.post('/:id/suspend', validate({ params: idParams, body: reasonBody }), statusChange('suspend'));
// Deactivation keeps the row so historical audit and workflow references stay attributable.
router.post('/:id/deactivate', validate({ params: idParams, body: reasonBody }), statusChange('deactivate'));

/**
 * Issues a new temporary password for a pending or active account, returned once in the response. The person must
 * change it at their next sign-in; the lockout is cleared, a pending account becomes active, every session is
 * signed out and the reset is audited as a sensitive event. Not for one's own account (use My account instead), and
 * a suspended or deactivated account must be reactivated first.
 */
router.post('/:id/reset-password', validate({ params: idParams }), async (req, res) => {
  const user = await models.User.findByPk(req.params.id);
  if (!user) throw notFound('User');
  if (user.id === req.user.id) throw forbidden('Change your own password from My account');
  accountWorkflow.assert(
    user.status,
    'reset_password',
    `This account is ${user.status}. Reactivate it before resetting the password.`,
  );
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await sequelize.transaction(async (t) => {
    await user.update(
      {
        passwordHash,
        mustChangePassword: true,
        status: accountWorkflow.next(user.status, 'reset_password'),
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      },
      { transaction: t },
    );
    await revokeAllSessions(user.id, 'admin_reset', t);
    await audit(
      { action: 'user.password_reset', resourceType: 'User', resourceId: user.id, sensitive: true },
      { transaction: t },
    );
  });
  res.json({ data: { id: user.id, status: user.status }, temporaryPassword });
});

router.post('/:id/revoke-sessions', validate({ params: idParams }), async (req, res) => {
  await sequelize.transaction(async (t) => {
    await revokeAllSessions(req.params.id, 'admin_revoked', t);
    await audit(
      { action: 'user.sessions_revoked', resourceType: 'User', resourceId: req.params.id },
      { transaction: t },
    );
  });
  res.json({ data: { ok: true } });
});

router.post('/:id/resend-invitation', validate({ params: idParams }), async (req, res) => {
  const user = await models.User.findByPk(req.params.id);
  if (!user) throw notFound('User');
  if (user.status !== 'pending') throw badRequest('Only pending accounts can be re-invited');
  await sendActivation(user);
  await audit({ action: 'user.invitation_sent', resourceType: 'User', resourceId: user.id });
  res.json({ data: { ok: true } });
});

router.post('/:id/unlock', validate({ params: idParams }), async (req, res) => {
  await models.User.update({ lockedUntil: null, failedLoginCount: 0 }, { where: { id: req.params.id } });
  await audit({ action: 'user.unlocked', resourceType: 'User', resourceId: req.params.id });
  res.json({ data: { ok: true } });
});

export default router;
