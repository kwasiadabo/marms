/**
 * Migration: seal the audit trail with a keyed HMAC chain.
 *
 * Adds AuditEvents.hashVersion. Existing rows keep version 1 (the legacy unkeyed SHA-256 chain); events written from
 * now on use version 2 (HMAC-SHA256 with AUDIT_HMAC_SECRET). Adding the column is a schema change, so it does not fire
 * the table's append-only trigger, and existing rows are not rewritten: the chain stays verifiable throughout, and
 * every event from this point forward is anchored by a key held outside the database.
 *
 * @author Kwasi Adabo Boakye
 */

/**
 * Tells whether a column exists on a table.
 *
 * @param {import('sequelize').QueryInterface} qi Query interface.
 * @param {string} table Table name.
 * @param {string} column Column name.
 * @returns {Promise<boolean>}
 */
async function columnExists(qi, table, column) {
  const [rows] = await qi.sequelize.query(
    'SELECT 1 AS x FROM sys.columns WHERE object_id = OBJECT_ID(:table) AND name = :column',
    { replacements: { table, column } },
  );
  return rows.length > 0;
}

/**
 * Adds the hashVersion column to AuditEvents when it is missing.
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function up({ queryInterface: qi }) {
  const { DataTypes } = await import('sequelize');
  if (!(await columnExists(qi, 'AuditEvents', 'hashVersion'))) {
    await qi.addColumn('AuditEvents', 'hashVersion', {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    });
  }
}

/**
 * Removes the hashVersion column.
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function down({ queryInterface: qi }) {
  if (await columnExists(qi, 'AuditEvents', 'hashVersion')) {
    await qi.removeColumn('AuditEvents', 'hashVersion');
  }
}
