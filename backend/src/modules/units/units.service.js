/**
 * Checks on the library unit chosen for an item or a digitisation project.
 *
 * Once at least one unit is in use, every new item and project must name the unit it belongs to. A unit must exist
 * and not be retired to be chosen; a record already in a retired unit keeps it, because the check runs only when the
 * unit is set or changed.
 *
 * @author Kwasi Adabo Boakye
 */

import { models } from '../../database/models/index.js';
import { validationError } from '../../utils/errors.js';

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
