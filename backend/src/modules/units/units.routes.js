/**
 * HTTP routes for the library's units, mounted at /api/v1/units.
 *
 * - GET / lists the units with the number of items and digitisation projects in each, for the dropdowns and the
 *   units page (any signed-in staff member). Retired units are included only with `includeRetired=true`.
 * - POST / adds a unit, PATCH /:id renames, recodes, retires or restores one ("units.manage").
 * - GET /archives-index downloads the Archives Index as a Word document: every unit's items, shelf by shelf, laid
 *   out like the library's handwritten index ("items.read"). `unitId` limits it to one unit. Each download is audited.
 * - DELETE /:id removes a unit that no item or project has ever belonged to ("units.manage"); a unit in use is
 *   retired instead, so its records keep pointing at it.
 *
 * Unit names and codes are unique (ignoring capital letters), and every change is audited.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { Op, UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, optionalText, requiredText, boolish, uuid } from '../../validators/common.js';
import { conflict, notFound, validationError } from '../../utils/errors.js';
import { audit, diff } from '../../services/audit.service.js';
import { archivesIndexDocx } from './archivesIndex.service.js';

const router = Router();
router.use(authenticate);

const unitBody = z
  .object({
    code: requiredText(20)
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z0-9][A-Z0-9-]*$/.test(v), 'Use letters, numbers and hyphens only'),
    name: requiredText(200),
    description: optionalText(1000),
    active: z.boolean().optional(),
  })
  .strict();

const listQuery = z.object({ includeRetired: boolish.optional() });

/**
 * Turns a duplicate name or code from the database into a message on the field concerned.
 *
 * @param {Error} err The error thrown while saving.
 * @param {object} body The values entered.
 * @returns {Error} The error to throw.
 */
async function duplicate(err, body) {
  if (!(err instanceof UniqueConstraintError)) return err;
  const clash = body.name && (await models.Unit.findOne({ where: { name: body.name } }));
  return clash
    ? validationError([{ path: 'name', message: `There is already a unit called "${body.name}"` }])
    : validationError([{ path: 'code', message: `The code ${body.code} is already used by another unit` }]);
}

/**
 * Counts the items and projects in each unit.
 *
 * @returns {Promise<Record<string, { itemCount: number, projectCount: number }>>}
 */
async function usage() {
  const count = (model) =>
    model.findAll({
      attributes: ['unitId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      where: { unitId: { [Op.ne]: null } },
      group: ['unitId'],
      raw: true,
    });
  const [items, projects] = await Promise.all([count(models.Item), count(models.DigitisationProject)]);
  const out = {};
  for (const r of items) (out[r.unitId] ??= { itemCount: 0, projectCount: 0 }).itemCount = Number(r.n);
  for (const r of projects) (out[r.unitId] ??= { itemCount: 0, projectCount: 0 }).projectCount = Number(r.n);
  return out;
}

const withUsage = (unit, counts) => ({ ...unit.toJSON(), itemCount: 0, projectCount: 0, ...counts[unit.id] });

/**
 * @openapi
 * /units:
 *   get: { tags: [Units], summary: List library units with item and project counts, responses: { 200: { description: Units } } }
 *   post: { tags: [Units], summary: Add a unit (units.manage), responses: { 201: { description: Created } } }
 */
router.get(
  '/',
  requireAnyPermission('items.read', 'digitisation.manage', 'digitisation.capture', 'digitisation.qa', 'units.manage'),
  validate({ query: listQuery }),
  async (req, res) => {
    const [units, counts] = await Promise.all([
      models.Unit.findAll({ where: req.query.includeRetired ? {} : { active: true }, order: [['name', 'ASC']] }),
      usage(),
    ]);
    res.json({ data: units.map((u) => withUsage(u, counts)) });
  },
);

/**
 * @openapi
 * /units/archives-index:
 *   get: { tags: [Units], summary: Download the Archives Index of every unit, or of one, as a Word document (items.read), responses: { 200: { description: A .docx file } } }
 */
router.get(
  '/archives-index',
  requirePermission('items.read'),
  validate({ query: z.object({ unitId: uuid.optional() }) }),
  async (req, res) => {
    const doc = await archivesIndexDocx({ unitId: req.query.unitId });
    await audit({
      action: 'unit.index_downloaded',
      resourceType: 'Unit',
      resourceId: req.query.unitId ?? null,
      metadata: { units: doc.units, items: doc.items },
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(doc.buffer);
  },
);

router.post('/', requirePermission('units.manage'), validate({ body: unitBody }), async (req, res) => {
  try {
    const unit = await sequelize.transaction(async (t) => {
      const u = await models.Unit.create(req.body, { transaction: t });
      await audit(
        { action: 'unit.create', resourceType: 'Unit', resourceId: u.id, after: req.body },
        { transaction: t },
      );
      return u;
    });
    res.status(201).json({ data: withUsage(unit, {}) });
  } catch (err) {
    throw await duplicate(err, req.body);
  }
});

router.patch(
  '/:id',
  requirePermission('units.manage'),
  validate({ params: idParams, body: unitBody.partial() }),
  async (req, res) => {
    try {
      const unit = await sequelize.transaction(async (t) => {
        const u = await models.Unit.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!u) throw notFound('Unit');
        const before = u.toJSON();
        await u.update(req.body, { transaction: t });
        const action =
          req.body.active === false ? 'unit.retire' : req.body.active === true ? 'unit.restore' : 'unit.update';
        await audit(
          { action, resourceType: 'Unit', resourceId: u.id, ...diff(before, u.toJSON()) },
          { transaction: t },
        );
        return u;
      });
      res.json({ data: withUsage(unit, await usage()) });
    } catch (err) {
      throw await duplicate(err, req.body);
    }
  },
);

router.delete('/:id', requirePermission('units.manage'), validate({ params: idParams }), async (req, res) => {
  const unit = await models.Unit.findByPk(req.params.id);
  if (!unit) throw notFound('Unit');
  const used =
    (await models.Item.count({ where: { unitId: unit.id } })) +
    (await models.DigitisationProject.count({ where: { unitId: unit.id } }));
  if (used) throw conflict('Items or projects belong to this unit. Retire it instead, so their records keep it.');
  await sequelize.transaction(async (t) => {
    await unit.destroy({ transaction: t });
    await audit(
      { action: 'unit.delete', resourceType: 'Unit', resourceId: unit.id, before: unit.toJSON() },
      { transaction: t },
    );
  });
  res.status(204).end();
});

export default router;
