/**
 * Model registry.
 *
 * Defines every model on the shared Sequelize connection, applies the associations between them and exports them as
 * `models`. Services import models from here so they all share the same definitions and connection pool.
 *
 * @author Kwasi Adabo Boakye
 */

import { sequelize } from '../../config/database.js';
import defineIdentity from './identity.js';
import defineSystem from './system.js';
import defineLibrary from './library.js';
import defineDigitisation from './digitisation.js';
import defineSearchRoom from './searchroom.js';
import defineSafeguarding from './safeguarding.js';
import defineAccessions from './accessions.js';
import defineAudiovisual from './audiovisual.js';
import { applyAssociations } from '../associations.js';

export const models = {
  ...defineIdentity(sequelize),
  ...defineSystem(sequelize),
  ...defineLibrary(sequelize),
  ...defineDigitisation(sequelize),
  ...defineSearchRoom(sequelize),
  ...defineSafeguarding(sequelize),
  ...defineAccessions(sequelize),
  ...defineAudiovisual(sequelize),
};

applyAssociations(models);

export { sequelize };
export default models;
