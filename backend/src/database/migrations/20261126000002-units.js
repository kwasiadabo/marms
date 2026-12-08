/**
 * Migration: library units. Every item and digitisation project can belong to one of the library's units.
 *
 * - Creates the Units table (code, name, description, active) with unique names and codes.
 * - Adds Items.unitId and DigitisationProjects.unitId, references to a unit. Existing records have no unit until
 *   staff choose one; once a unit is set up, new items and projects must name theirs.
 * - Adds the "units.manage" permission and grants it to the Administrator and Senior Archivist roles of an existing
 *   database. (On a new database the roles seeder grants it.)
 *
 * The baseline migration builds tables from the current models, so on a new database the table and columns already
 * exist when this runs. Every step therefore checks first and only does what is missing.
 *
 * @author Kwasi Adabo Boakye
 */

import { DataTypes } from 'sequelize';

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

const REFERENCING = ['Items', 'DigitisationProjects'];

/**
 * Applies the change.
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function up({ queryInterface: qi }) {
  const q = (sql, replacements) => qi.sequelize.query(sql, { replacements });

  if (!(await tableExists(qi, 'Units'))) {
    await qi.createTable('Units', {
      id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
      code: { type: DataTypes.STRING(20), allowNull: false },
      name: { type: DataTypes.STRING(200), allowNull: false },
      description: { type: DataTypes.STRING(1000), allowNull: true },
      active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });
    await qi.addIndex('Units', { unique: true, fields: ['name'] });
    await qi.addIndex('Units', { unique: true, fields: ['code'] });
  }

  for (const table of REFERENCING) {
    const cols = await qi.describeTable(table);
    if (cols.unitId) continue;
    await qi.addColumn(table, 'unitId', { type: DataTypes.UUID, allowNull: true });
    await qi.addConstraint(table, {
      type: 'foreign key',
      name: `FK_${table}_unitId`,
      fields: ['unitId'],
      references: { table: 'Units', field: 'id' },
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    });
    await qi.addIndex(table, { fields: ['unitId'] });
  }

  // Existing database: add the permission and grant it to the roles that have it by default.
  const [[roleCount]] = await q('SELECT COUNT(*) AS n FROM Roles');
  if (Number(roleCount.n) > 0) {
    await q(`
      IF NOT EXISTS (SELECT 1 FROM Permissions WHERE code = 'units.manage')
        INSERT INTO Permissions (id, code, groupName, description, createdAt, updatedAt)
        VALUES (NEWID(), 'units.manage', 'units',
                'Set up the library units that items and digitisation projects belong to',
                SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET())`);
    await q(`
      INSERT INTO RolePermissions (id, roleId, permissionId, createdAt, updatedAt)
      SELECT NEWID(), r.id, p.id, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET()
      FROM Roles r CROSS JOIN Permissions p
      WHERE r.code IN ('administrator', 'senior_archivist') AND p.code = 'units.manage'
        AND NOT EXISTS (SELECT 1 FROM RolePermissions rp WHERE rp.roleId = r.id AND rp.permissionId = p.id)`);
  }
}

/**
 * Removes the unit columns and the Units table. The permission is left in place (harmless without the routes).
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function down({ queryInterface: qi }) {
  for (const table of REFERENCING) {
    const cols = await qi.describeTable(table);
    if (!cols.unitId) continue;
    await qi.removeConstraint(table, `FK_${table}_unitId`).catch(() => {});
    await qi.removeIndex(table, ['unitId']).catch(() => {});
    await qi.removeColumn(table, 'unitId');
  }
  if (await tableExists(qi, 'Units')) await qi.dropTable('Units');
}
