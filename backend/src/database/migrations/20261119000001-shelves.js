/**
 * Migration: shelves are chosen from a managed list instead of typed in.
 *
 * - Creates the Shelves table (name, area, notes, active).
 * - Replaces the free-text Items.shelfLocation with Items.shelfId, a reference to a shelf. Every distinct shelf
 *   location already typed in becomes a shelf (spaces trimmed; spellings that differ only in capital letters become
 *   one shelf), and each item is linked to it before the old column is dropped.
 * - Grants the new "shelves.manage" permission to the Administrator and Senior Archivist roles of an existing
 *   database. (On a new database the roles seeder grants it.)
 *
 * The baseline migration builds tables from the current models, so on a new database the Shelves table and the
 * shelfId column already exist when this runs. Every step therefore checks first and only does what is missing.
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

/**
 * Applies the change.
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function up({ queryInterface: qi }) {
  const q = (sql, replacements) => qi.sequelize.query(sql, { replacements });

  if (!(await tableExists(qi, 'Shelves'))) {
    await qi.createTable('Shelves', {
      id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
      name: { type: DataTypes.STRING(255), allowNull: false },
      area: { type: DataTypes.STRING(120), allowNull: true },
      notes: { type: DataTypes.STRING(500), allowNull: true },
      active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    });
    await qi.addIndex('Shelves', { unique: true, fields: ['name'] });
    await qi.addIndex('Shelves', { fields: ['area'] });
  }

  const items = await qi.describeTable('Items');
  if (!items.shelfId) {
    await qi.addColumn('Items', 'shelfId', { type: DataTypes.UUID, allowNull: true });
    await qi.addConstraint('Items', {
      type: 'foreign key',
      name: 'FK_Items_shelfId',
      fields: ['shelfId'],
      references: { table: 'Shelves', field: 'id' },
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    });
    await qi.addIndex('Items', { fields: ['shelfId'] });
  }

  if (items.shelfLocation) {
    // One shelf per distinct location already in use, then link each item to its shelf.
    await q(`
      INSERT INTO Shelves (id, name, active, createdAt, updatedAt)
      SELECT NEWID(), v.name, 1, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET()
      FROM (SELECT DISTINCT LTRIM(RTRIM(shelfLocation)) AS name FROM Items
            WHERE shelfLocation IS NOT NULL AND LTRIM(RTRIM(shelfLocation)) <> '') v
      WHERE NOT EXISTS (SELECT 1 FROM Shelves s WHERE s.name = v.name)`);
    await q(`
      UPDATE i SET i.shelfId = s.id
      FROM Items i JOIN Shelves s ON s.name = LTRIM(RTRIM(i.shelfLocation))
      WHERE i.shelfId IS NULL`);
    await qi.removeColumn('Items', 'shelfLocation');
  }

  // Existing database: add the permission and grant it to the roles that have it by default.
  const [[roleCount]] = await q('SELECT COUNT(*) AS n FROM Roles');
  if (Number(roleCount.n) > 0) {
    await q(`
      IF NOT EXISTS (SELECT 1 FROM Permissions WHERE code = 'shelves.manage')
        INSERT INTO Permissions (id, code, groupName, description, createdAt, updatedAt)
        VALUES (NEWID(), 'shelves.manage', 'shelves', 'Set up the list of shelves that items are placed on',
                SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET())`);
    await q(`
      INSERT INTO RolePermissions (id, roleId, permissionId, createdAt, updatedAt)
      SELECT NEWID(), r.id, p.id, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET()
      FROM Roles r CROSS JOIN Permissions p
      WHERE r.code IN ('administrator', 'senior_archivist') AND p.code = 'shelves.manage'
        AND NOT EXISTS (SELECT 1 FROM RolePermissions rp WHERE rp.roleId = r.id AND rp.permissionId = p.id)`);
  }
}

/**
 * Puts the free-text shelf location back, filled from each item's shelf, and removes the Shelves table.
 * The permission is left in place (harmless without the routes).
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function down({ queryInterface: qi }) {
  const items = await qi.describeTable('Items');
  if (!items.shelfLocation) await qi.addColumn('Items', 'shelfLocation', { type: DataTypes.STRING(255) });
  if (items.shelfId) {
    await qi.sequelize.query('UPDATE i SET i.shelfLocation = s.name FROM Items i JOIN Shelves s ON s.id = i.shelfId');
    await qi.removeConstraint('Items', 'FK_Items_shelfId').catch(() => {});
    await qi.removeIndex('Items', ['shelfId']).catch(() => {});
    await qi.removeColumn('Items', 'shelfId');
  }
  if (await tableExists(qi, 'Shelves')) await qi.dropTable('Shelves');
}
