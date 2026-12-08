/**
 * Seeder: a record group for the video and sound recordings of cases and proceedings, which the plan keeps in a group
 * of their own. The code "AV" is a placeholder: staff can change it to the code the archive gives the group.
 *
 * It is added only if no group with that code exists, so changes staff make are never overwritten.
 *
 * @author Kwasi Adabo Boakye
 */

import { models } from '../models/index.js';

/**
 * Adds the audio-visual record group if it is missing.
 *
 * @returns {Promise<void>}
 */
export async function up() {
  await models.Unit.findOrCreate({
    where: { code: 'AV' },
    defaults: {
      code: 'AV',
      name: 'Audio-visual recordings',
      description:
        'Video and sound recordings of cases, arbitrations and proceedings at Manhyia, with their Twi transcriptions and English translations. Change the code to the one the archive uses.',
    },
  });
}

/**
 * Intentionally does nothing: recordings may already be placed in the group.
 *
 * @returns {Promise<void>}
 */
export async function down() {}
