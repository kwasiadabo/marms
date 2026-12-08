/**
 * Human-readable reference numbers, such as MA/2026/0007 for an item and REQ/2026/0012 for a request.
 *
 * Numbers come from a counter per prefix and year held in the ReferenceSequence table. The counter row is locked
 * while it is read and increased, so two people registering items at the same moment never receive the same number.
 *
 * @author Kwasi Adabo Boakye
 */

import { models, sequelize } from '../database/models/index.js';

/**
 * Returns the next reference number for a prefix in the current year.
 *
 * @param {string} prefix Prefix, for example "MA" or "REQ".
 * @param {{ transaction?: import('sequelize').Transaction }} [options] Use the caller's transaction so the number is
 *   only consumed if the record is saved.
 * @returns {Promise<string>} The reference number, for example "MA/2026/0007".
 */
export async function nextReference(prefix, { transaction } = {}) {
  const year = new Date().getUTCFullYear();
  const scope = `${prefix}/${year}`;

  /**
   * Reads and advances the counter inside a transaction.
   *
   * @param {import('sequelize').Transaction} t Transaction to work in.
   * @returns {Promise<number>} The number to use.
   */
  const take = async (t) => {
    let row = await models.ReferenceSequence.findOne({ where: { scope }, transaction: t, lock: t.LOCK.UPDATE });
    if (!row) row = await models.ReferenceSequence.create({ scope, nextValue: 1 }, { transaction: t });
    const value = row.nextValue;
    await row.update({ nextValue: value + 1 }, { transaction: t });
    return value;
  };
  const value = transaction ? await take(transaction) : await sequelize.transaction(take);
  return `${scope}/${String(value).padStart(4, '0')}`;
}
