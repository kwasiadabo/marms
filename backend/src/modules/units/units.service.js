/**
 * Checks on the library unit chosen for an item or a digitisation project.
 *
 * Once at least one unit is in use, every new item and project must name the unit it belongs to. A unit must exist
 * and not be retired to be chosen; a record already in a retired unit keeps it, because the check runs only when the
 * unit is set or changed.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models } from '../../database/models/index.js';
import { notFound, validationError } from '../../utils/errors.js';

/**
 * Checks a chosen unit.
 *
 * @param {string|null|undefined} unitId The chosen unit, or nothing.
 * @param {object} [options]
 * @param {boolean} [options.required=false] Refuse an empty unit while any unit is in use (new records, or clearing
 *   the unit of an existing one).
 * @param {import('sequelize').Transaction} [options.transaction]
 * @returns {Promise<void>}
 * @throws {AppError} 422 on the unitId field.
 */
export async function assertUnitUsable(unitId, { required = false, transaction } = {}) {
  if (!unitId) {
    if (required && (await models.Unit.count({ where: { active: true }, transaction })))
      throw validationError([{ path: 'unitId', message: 'Choose the record group this belongs to' }]);
    return;
  }
  const unit = await models.Unit.findByPk(unitId, { transaction });
  if (!unit) throw validationError([{ path: 'unitId', message: 'Choose a record group from the list' }]);
  if (!unit.active)
    throw validationError([{ path: 'unitId', message: `${unit.name} has been retired. Choose another record group.` }]);
}

export const unitInclude = { model: models.Unit, as: 'unit', attributes: ['id', 'code', 'name', 'active'] };

/**
 * The next free archival reference in a class: the class's prefix (such as "MAG 1/6/") followed by one more than the
 * highest number in use, or 1 in an empty class.
 *
 * @param {string} classId The class.
 * @param {{ transaction?: import('sequelize').Transaction }} [options]
 * @returns {Promise<{ prefix: string, next: number, reference: string, recordClass: object }>}
 * @throws {AppError} 404 when the class does not exist.
 */
export async function nextArchivalReference(classId, { transaction } = {}) {
  const cls = await models.RecordClass.findByPk(classId, {
    include: [{ model: models.Unit, as: 'unit' }],
    transaction,
  });
  if (!cls) throw notFound('Class');
  const prefix = `${cls.unit.code}/${cls.code}/`;
  const rows = await models.Item.findAll({
    where: { archivalReference: { [Op.like]: `${prefix}%` } },
    attributes: ['archivalReference'],
    raw: true,
    transaction,
  });
  const numbers = rows
    .map((r) => r.archivalReference.slice(prefix.length))
    .filter((rest) => /^\d+$/.test(rest))
    .map(Number);
  const next = numbers.length ? Math.max(...numbers) + 1 : 1;
  return { prefix, next, reference: `${prefix}${next}`, recordClass: cls };
}
