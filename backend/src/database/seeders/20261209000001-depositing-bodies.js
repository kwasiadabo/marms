/**
 * Seeder: the offices that transfer records to the Manhyia Archives, each with the record group its records go into.
 * Staff add families, private donors and other bodies as they deposit material.
 *
 * Only bodies that do not exist yet are added, so changes staff have made are never overwritten. It runs in every
 * environment, production included.
 *
 * @author Kwasi Adabo Boakye
 */

import { models } from '../models/index.js';

export const DEPOSITING_BODIES = [
  { name: 'Kumasi Traditional Council', kind: 'council', group: 'MAG 1' },
  { name: "Asantehene's Private Secretary's Office", kind: 'palace_office', group: 'MAG 2' },
  { name: "Asantehene's Treasury", kind: 'palace_office', group: 'MAG 4' },
  { name: "Chief Court Registrar's Office", kind: 'court', group: 'MAG 7' },
  { name: 'Asanteman Council', kind: 'council', group: 'MAG 21' },
];

/**
 * Adds the depositing bodies that do not exist yet.
 *
 * @returns {Promise<void>}
 */
export async function up() {
  for (const b of DEPOSITING_BODIES) {
    const unit = await models.Unit.findOne({ where: { code: b.group } });
    await models.DepositingBody.findOrCreate({
      where: { name: b.name },
      defaults: { name: b.name, kind: b.kind, unitId: unit?.id ?? null },
    });
  }
}

/**
 * Intentionally does nothing: accessions may already name these bodies.
 *
 * @returns {Promise<void>}
 */
export async function down() {}
