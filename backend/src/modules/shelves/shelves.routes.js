/**
 * HTTP routes for the list of shelves, mounted at /api/v1/shelves.
 *
 * - GET / lists the shelves with the number of items on each, for the item form's dropdown and the shelves page
 *   ("items.read": every staff member). Retired shelves are included only with `includeRetired=true`.
 * - POST / adds a shelf, PATCH /:id renames, regroups, retires or restores one ("shelves.manage").
 * - DELETE /:id removes a shelf that no item has ever been placed on ("shelves.manage"); a shelf in use is retired
 *   instead, so items and their history keep pointing at it.
 *
 * Shelf names are unique (ignoring capital letters), and every change is audited.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { Op, UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { idParams, optionalText, requiredText, boolish } from '../../validators/common.js';
import { conflict, notFound, validationError } from '../../utils/errors.js';
import { audit, diff } from '../../services/audit.service.js';

const router = Router();
router.use(authenticate);

const shelfBody = z
  .object({
    name: requiredText(255),
    area: optionalText(120),
    notes: optionalText(500),
    active: z.boolean().optional(),
  })
  .strict();

const listQuery = z.object({ includeRetired: boolish.optional() });

/**
 * Turns a duplicate-name error from the database into a message on the name field.
 *
 * @param {Error} err The error thrown while saving.
 * @param {string} name The name that was entered.
 * @returns {Error} The error to throw.
 */
const duplicateName = (err, name) =>
  err instanceof UniqueConstraintError
    ? validationError([{ path: 'name', message: `There is already a location called "${name}"` }])
    : err;

/**
 * @openapi
 * /shelves:
 *   get: { tags: [Shelves], summary: List shelves with item counts (items.read), responses: { 200: { description: Shelves } } }
 *   post: { tags: [Shelves], summary: Add a shelf (shelves.manage), responses: { 201: { description: Created } } }
 */
router.get('/', requirePermission('items.read'), validate({ query: listQuery }), async (req, res) => {
  const [shelves, counts] = await Promise.all([
    models.Shelf.findAll({
      where: req.query.includeRetired ? {} : { active: true },
      order: [
        ['area', 'ASC'],
        ['name', 'ASC'],
      ],
    }),
    models.Item.findAll({
      attributes: ['shelfId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      where: { shelfId: { [Op.ne]: null } },
      group: ['shelfId'],
      raw: true,
    }),
  ]);
  const byShelf = Object.fromEntries(counts.map((c) => [c.shelfId, Number(c.n)]));
  res.json({ data: shelves.map((s) => ({ ...s.toJSON(), itemCount: byShelf[s.id] ?? 0 })) });
});

router.post('/', requirePermission('shelves.manage'), validate({ body: shelfBody }), async (req, res) => {
  try {
    const shelf = await sequelize.transaction(async (t) => {
      const s = await models.Shelf.create(req.body, { transaction: t });
      await audit(
        { action: 'shelf.create', resourceType: 'Shelf', resourceId: s.id, after: req.body },
        { transaction: t },
      );
      return s;
    });
    res.status(201).json({ data: { ...shelf.toJSON(), itemCount: 0 } });
  } catch (err) {
    throw duplicateName(err, req.body.name);
  }
});

router.patch(
  '/:id',
  requirePermission('shelves.manage'),
  validate({ params: idParams, body: shelfBody.partial() }),
  async (req, res) => {
    try {
      const shelf = await sequelize.transaction(async (t) => {
        const s = await models.Shelf.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!s) throw notFound('Shelf');
        const before = s.toJSON();
        await s.update(req.body, { transaction: t });
        const action =
          req.body.active === false ? 'shelf.retire' : req.body.active === true ? 'shelf.restore' : 'shelf.update';
        await audit(
          { action, resourceType: 'Shelf', resourceId: s.id, ...diff(before, s.toJSON()) },
          { transaction: t },
        );
        return s;
      });
      res.json({ data: { ...shelf.toJSON(), itemCount: await models.Item.count({ where: { shelfId: shelf.id } }) } });
    } catch (err) {
      throw duplicateName(err, req.body.name);
    }
  },
);

router.delete('/:id', requirePermission('shelves.manage'), validate({ params: idParams }), async (req, res) => {
  const shelf = await models.Shelf.findByPk(req.params.id);
  if (!shelf) throw notFound('Shelf');
  if (await models.Item.count({ where: { shelfId: shelf.id } }))
    throw conflict('Records have been placed on this location. Retire it instead, so their records keep it.');
  await sequelize.transaction(async (t) => {
    await shelf.destroy({ transaction: t });
    await audit(
      { action: 'shelf.delete', resourceType: 'Shelf', resourceId: shelf.id, before: shelf.toJSON() },
      { transaction: t },
    );
  });
  res.status(204).end();
});

export default router;
