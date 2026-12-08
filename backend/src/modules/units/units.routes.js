/**
 * HTTP routes for record groups (internally "units") and their classes, mounted at /api/v1/units.
 *
 * A record group is one of the archive's groups, such as "MAG 1 Kumasi Traditional Council". Each has classes and
 * sub-classes, such as "MAG 1/6 Land and Boundary Disputes" or "MAG 2/2/1 Personal Letters of Nana Prempeh I".
 *
 * - GET /:id shows a record group with its classes and the number of records in each ("items.read").
 * - POST /:id/classes adds a class; PATCH /classes/:classId changes, retires or restores one; DELETE
 *   /classes/:classId removes one no record has ever been placed in ("units.manage").
 * - GET /classes/:classId/next-reference suggests the next archival reference in a class, such as "MAG 1/6/24"
 *   ("items.catalogue").
 *
 * - GET / lists the units with the number of items and digitisation projects in each, for the dropdowns and the
 *   units page (any signed-in staff member). Retired units are included only with `includeRetired=true`.
 * - POST / adds a unit, PATCH /:id renames, recodes, retires or restores one ("units.manage").
 * - GET /class-list downloads the Class List as a Word document: every record group's classes and records, in
 *   reference order ("items.read"). `unitId` limits it to one record group. Each download is audited.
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
import { classListDocx } from './classList.service.js';

const router = Router();
router.use(authenticate);

const unitBody = z
  .object({
    code: requiredText(20)
      .transform((v) =>
        v
          .toUpperCase()
          .replace(/\s+/g, ' ')
          .replace(/\s*\/\s*/g, '/'),
      )
      .refine((v) => /^[A-Z0-9][A-Z0-9 ./-]*$/.test(v), 'Use letters, numbers, spaces, slashes and hyphens only'),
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
    ? validationError([{ path: 'name', message: `There is already a record group called "${body.name}"` }])
    : validationError([{ path: 'code', message: `The code ${body.code} is already used by another record group` }]);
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
 * /units/class-list:
 *   get: { tags: [Units], summary: Download the Class List of every record group, or of one, as a Word document (items.read), responses: { 200: { description: A .docx file } } }
 */
router.get(
  '/class-list',
  requirePermission('items.read'),
  validate({ query: z.object({ unitId: uuid.optional() }) }),
  async (req, res) => {
    const doc = await classListDocx({ unitId: req.query.unitId });
    await audit({
      action: 'unit.class_list_downloaded',
      resourceType: 'Unit',
      resourceId: req.query.unitId ?? null,
      metadata: { groups: doc.groups, items: doc.items },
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
  if (used)
    throw conflict('Records or projects belong to this record group. Retire it instead, so their records keep it.');
  await sequelize.transaction(async (t) => {
    await unit.destroy({ transaction: t });
    await audit(
      { action: 'unit.delete', resourceType: 'Unit', resourceId: unit.id, before: unit.toJSON() },
      { transaction: t },
    );
  });
  res.status(204).end();
});

const classBody = z
  .object({
    code: requiredText(40)
      .transform((v) => v.replace(/\s+/g, '').replace(/^\/+|\/+$/g, ''))
      .refine(
        (v) => /^[A-Za-z0-9]+(\/[A-Za-z0-9]+)*$/.test(v),
        'Use numbers or letters separated by slashes, such as 6 or 2/1',
      ),
    title: requiredText(500),
    dateRange: optionalText(60),
    notes: optionalText(2000),
    active: z.boolean().optional(),
  })
  .strict();
const classParams = z.object({ classId: uuid });

/**
 * Sorts class codes the way people read them: 2 before 10, and 2/1 just after 2.
 *
 * @param {{ code: string }} a A class.
 * @param {{ code: string }} b Another class.
 * @returns {number}
 */
const byCode = (a, b) => {
  const x = a.code.split('/');
  const y = b.code.split('/');
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const c = x[i].localeCompare(y[i], 'en', { numeric: true });
    if (c) return c;
  }
  return 0;
};

/**
 * Turns a duplicate class code into a message on the code field.
 *
 * @param {Error} err The error thrown while saving.
 * @param {string} code The code entered.
 * @returns {Error}
 */
const duplicateClass = (err, code) =>
  err instanceof UniqueConstraintError
    ? validationError([{ path: 'code', message: `This record group already has a class ${code}` }])
    : err;

/**
 * @openapi
 * /units/{id}:
 *   get: { tags: [Units], summary: A record group with its classes and record counts (items.read), responses: { 200: { description: Record group } } }
 */
router.get('/:id', requirePermission('items.read'), validate({ params: idParams }), async (req, res) => {
  const unit = await models.Unit.findByPk(req.params.id);
  if (!unit) throw notFound('Record group');
  const [classes, counts, unclassed] = await Promise.all([
    models.RecordClass.findAll({ where: { unitId: unit.id } }),
    models.Item.findAll({
      attributes: ['classId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      where: { unitId: unit.id, classId: { [Op.ne]: null } },
      group: ['classId'],
      raw: true,
    }),
    models.Item.count({ where: { unitId: unit.id, classId: null } }),
  ]);
  const byClass = Object.fromEntries(counts.map((c) => [c.classId, Number(c.n)]));
  res.json({
    data: {
      ...withUsage(unit, await usage()),
      classes: classes
        .map((c) => ({ ...c.toJSON(), reference: `${unit.code}/${c.code}`, itemCount: byClass[c.id] ?? 0 }))
        .sort(byCode),
      unclassedCount: unclassed,
    },
  });
});

router.post(
  '/:id/classes',
  requirePermission('units.manage'),
  validate({ params: idParams, body: classBody }),
  async (req, res) => {
    const unit = await models.Unit.findByPk(req.params.id);
    if (!unit) throw notFound('Record group');
    try {
      const cls = await sequelize.transaction(async (t) => {
        const c = await models.RecordClass.create({ ...req.body, unitId: unit.id }, { transaction: t });
        await audit(
          {
            action: 'record_class.create',
            resourceType: 'RecordClass',
            resourceId: c.id,
            after: { reference: `${unit.code}/${c.code}`, title: c.title },
          },
          { transaction: t },
        );
        return c;
      });
      res.status(201).json({ data: { ...cls.toJSON(), reference: `${unit.code}/${cls.code}`, itemCount: 0 } });
    } catch (err) {
      throw duplicateClass(err, req.body.code);
    }
  },
);

router.patch(
  '/classes/:classId',
  requirePermission('units.manage'),
  validate({ params: classParams, body: classBody.partial() }),
  async (req, res) => {
    try {
      const cls = await sequelize.transaction(async (t) => {
        const c = await models.RecordClass.findByPk(req.params.classId, { transaction: t, lock: t.LOCK.UPDATE });
        if (!c) throw notFound('Class');
        const before = c.toJSON();
        await c.update(req.body, { transaction: t });
        await audit(
          { action: 'record_class.update', resourceType: 'RecordClass', resourceId: c.id, ...diff(before, c.toJSON()) },
          { transaction: t },
        );
        return c;
      });
      res.json({ data: cls });
    } catch (err) {
      throw duplicateClass(err, req.body.code);
    }
  },
);

router.delete(
  '/classes/:classId',
  requirePermission('units.manage'),
  validate({ params: classParams }),
  async (req, res) => {
    const cls = await models.RecordClass.findByPk(req.params.classId);
    if (!cls) throw notFound('Class');
    if (await models.Item.count({ where: { classId: cls.id } }))
      throw conflict('Records are placed in this class. Retire it instead, so they keep it.');
    await sequelize.transaction(async (t) => {
      await cls.destroy({ transaction: t });
      await audit(
        { action: 'record_class.delete', resourceType: 'RecordClass', resourceId: cls.id, before: cls.toJSON() },
        { transaction: t },
      );
    });
    res.status(204).end();
  },
);

/**
 * @openapi
 * /units/classes/{classId}/next-reference:
 *   get: { tags: [Units], summary: The next free archival reference in a class (items.catalogue), responses: { 200: { description: Reference } } }
 */
router.get(
  '/classes/:classId/next-reference',
  requirePermission('items.catalogue'),
  validate({ params: classParams }),
  async (req, res) => {
    const cls = await models.RecordClass.findByPk(req.params.classId, {
      include: [{ model: models.Unit, as: 'unit' }],
    });
    if (!cls) throw notFound('Class');
    const prefix = `${cls.unit.code}/${cls.code}/`;
    const rows = await models.Item.findAll({
      where: { archivalReference: { [Op.like]: `${prefix}%` } },
      attributes: ['archivalReference'],
      raw: true,
    });
    const numbers = rows
      .map((r) => r.archivalReference.slice(prefix.length))
      .filter((rest) => /^\d+$/.test(rest))
      .map(Number);
    res.json({ data: { reference: `${prefix}${numbers.length ? Math.max(...numbers) + 1 : 1}` } });
  },
);

export default router;
