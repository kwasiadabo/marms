/**
 * Migration: safeguarding the records. Creates the MissingRecords, Stocktakes, StocktakeEntries and ConditionNotes
 * tables, with their foreign keys and indexes.
 *
 * The baseline migration builds tables from the current models, so on a new database these tables already exist when
 * this runs. Each table is therefore created only if it is missing, which brings an existing database up to date.
 *
 * @author Kwasi Adabo Boakye
 */

import { models } from '../models/index.js';

const MODELS = ['MissingRecord', 'Stocktake', 'StocktakeEntry', 'ConditionNote'];

/**
 * Tells whether a table exists in the database.
 *
 * @param {import('sequelize').QueryInterface} qi Query interface.
 * @param {string} table Table name.
 * @returns {Promise<boolean>}
 */
async function tableExists(qi, table) {
  const [rows] = await qi.sequelize.query('SELECT 1 AS x FROM sys.tables WHERE name = :table', {
    replacements: { table },
  });
  return rows.length > 0;
}

/**
 * The model's columns as plain column definitions, without the references Sequelize adds from associations (the
 * foreign keys are added separately, after every table exists).
 *
 * @param {import('sequelize').ModelStatic<any>} model The model.
 * @returns {object}
 */
function plainAttributes(model) {
  const out = {};
  for (const [name, attr] of Object.entries(model.getAttributes())) {
    const copy = { ...attr };
    for (const k of ['references', 'onDelete', 'onUpdate', 'Model', 'get', 'set', 'validate']) delete copy[k];
    out[name] = copy;
  }
  return out;
}

/**
 * Applies the change.
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function up({ queryInterface: qi }) {
  const created = [];
  for (const name of MODELS) {
    const model = models[name];
    const table = model.getTableName();
    if (await tableExists(qi, table)) continue;
    await qi.createTable(table, plainAttributes(model));
    created.push(model);
  }
  for (const model of created) {
    const table = model.getTableName();
    for (const [name, attr] of Object.entries(model.getAttributes())) {
      if (!attr.references) continue;
      const refTable =
        typeof attr.references.model === 'string' ? attr.references.model : attr.references.model.tableName;
      await qi.addConstraint(table, {
        type: 'foreign key',
        name: `FK_${table}_${name}`.slice(0, 128),
        fields: [attr.field || name],
        references: { table: refTable, field: attr.references.key || 'id' },
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
      });
    }
    for (const index of model.options.indexes || []) await qi.addIndex(table, index);
  }
}

/**
 * Reverts the change: drops the safeguarding tables, children first.
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function down({ queryInterface: qi }) {
  for (const name of [...MODELS].reverse()) {
    const table = models[name].getTableName();
    if (await tableExists(qi, table)) await qi.dropTable(table);
  }
}
