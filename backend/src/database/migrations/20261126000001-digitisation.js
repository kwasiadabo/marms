/**
 * Migration: digitisation projects and batches, quality review, and page-level OCR review (ported from UG-ARMS).
 *
 * - Creates the QualityProfiles, DigitisationProjects, DigitisationBatches, DigitisationItems,
 *   QualityAssuranceReviews, OcrPages and OcrRevisions tables, with their foreign keys and indexes.
 * - Adds ItemFiles.ocrRun (the scan's latest OCR run) and ItemFiles.qaStatus (outcome of quality review).
 * - Converts the OCR text already stored on scans into pages, one per page of text, each with a first revision
 *   taken from the engine. ItemFiles.ocrText now holds only approved text, which is what search reads. So that
 *   nothing already searchable disappears, the pages of scans whose OCR was checked, or whose item is published, are
 *   approved; the others wait for review and their text leaves search until someone approves it.
 * - Adds the permissions "digitisation.manage", "digitisation.capture", "digitisation.qa" and "ocr.review" and grants
 *   them to the default roles of an existing database. (On a new database the roles seeder grants them.)
 *
 * The baseline migration builds tables from the current models, so on a new database these tables and columns
 * already exist when this runs. Every step therefore checks first and only does what is missing.
 *
 * @author Kwasi Adabo Boakye
 */

import { DataTypes } from 'sequelize';
import { models } from '../models/index.js';

const NEW_MODELS = [
  'QualityProfile',
  'DigitisationProject',
  'DigitisationBatch',
  'DigitisationItem',
  'QualityAssuranceReview',
  'OcrPage',
  'OcrRevision',
];

const GRANTS = {
  'digitisation.manage': ['senior_archivist'],
  'digitisation.capture': ['digitisation_officer'],
  'digitisation.qa': ['senior_archivist', 'digitisation_officer', 'archivist'],
  'ocr.review': ['senior_archivist', 'digitisation_officer', 'archivist'],
};
const DESCRIPTIONS = {
  'digitisation.manage': 'Propose and approve digitisation projects, plan batches, and complete or fail them',
  'digitisation.capture': 'Capture the items in a digitisation batch and send it for quality review',
  'digitisation.qa': 'Review the quality of a batch captured by someone else, and approve it or ask for rework',
  'ocr.review': 'Correct the machine-read text of scans page by page and approve it for search',
};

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
 * Returns a model's column definitions without foreign key references and Sequelize-only properties, as the
 * baseline migration does.
 *
 * @param {import('sequelize').ModelStatic} model The model.
 * @returns {Record<string, object>} Column definitions.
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
  const q = (sql, replacements) => qi.sequelize.query(sql, { replacements });

  // 1. New tables, then their foreign keys and indexes (they reference each other).
  const created = [];
  for (const name of NEW_MODELS) {
    const model = models[name];
    if (await tableExists(qi, model.getTableName())) continue;
    await qi.createTable(model.getTableName(), plainAttributes(model));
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

  // 2. New columns on ItemFiles.
  const files = await qi.describeTable('ItemFiles');
  if (!files.ocrRun)
    await qi.addColumn('ItemFiles', 'ocrRun', { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 });
  if (!files.qaStatus)
    await qi.addColumn('ItemFiles', 'qaStatus', {
      type: DataTypes.STRING(40),
      allowNull: false,
      defaultValue: 'not_reviewed',
    });

  // 3. Existing OCR text becomes pages. Pages were joined with a form feed between them.
  const [rows] = await q(`
    SELECT f.id, f.ocrText, f.ocrConfidence, f.ocrCheckedById, f.ocrCheckedAt, i.status AS itemStatus
    FROM ItemFiles f JOIN Items i ON i.id = f.itemId
    WHERE f.ocrStatus = 'succeeded' AND f.ocrRun = 0
      AND NOT EXISTS (SELECT 1 FROM OcrPages p WHERE p.fileId = f.id)`);
  for (const f of rows) {
    const texts = String(f.ocrText || '')
      .split('\f')
      .map((t) => t.trim());
    const pages = texts.length ? texts : [''];
    const approved = Boolean(f.ocrCheckedAt) || f.itemStatus === 'published';
    const now = new Date();
    for (const [i, pageText] of pages.entries()) {
      const page = await models.OcrPage.create({
        fileId: f.id,
        run: 1,
        pageNumber: i + 1,
        text: pageText || null,
        confidence: f.ocrConfidence,
        needsReview: !approved,
        reviewStatus: approved ? 'approved' : 'pending',
        approvedForSearch: approved,
        currentRevision: 1,
        reviewedById: approved ? f.ocrCheckedById : null,
        reviewedAt: approved ? f.ocrCheckedAt || now : null,
      });
      await models.OcrRevision.create({ pageId: page.id, revision: 1, text: pageText || null, source: 'engine' });
    }
    await q(
      `UPDATE ItemFiles SET ocrRun = 1${approved ? '' : ', ocrText = NULL, ocrCheckedById = NULL, ocrCheckedAt = NULL'}
       WHERE id = :id`,
      { id: f.id },
    );
  }

  // 4. Existing database: add the permissions and grant them to the roles that have them by default.
  const [[roleCount]] = await q('SELECT COUNT(*) AS n FROM Roles');
  if (Number(roleCount.n) > 0) {
    for (const [code, roles] of Object.entries(GRANTS)) {
      await q(
        `IF NOT EXISTS (SELECT 1 FROM Permissions WHERE code = :code)
           INSERT INTO Permissions (id, code, groupName, description, createdAt, updatedAt)
           VALUES (NEWID(), :code, 'digitisation', :description, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET())`,
        { code, description: DESCRIPTIONS[code] },
      );
      await q(
        `INSERT INTO RolePermissions (id, roleId, permissionId, createdAt, updatedAt)
         SELECT NEWID(), r.id, p.id, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET()
         FROM Roles r CROSS JOIN Permissions p
         WHERE r.code IN (:roles) AND p.code = :code
           AND NOT EXISTS (SELECT 1 FROM RolePermissions rp WHERE rp.roleId = r.id AND rp.permissionId = p.id)`,
        { code, roles },
      );
    }
  }
}

/**
 * Removes the digitisation tables and the new ItemFiles columns. Each scan gets back the text of its latest OCR
 * pages, approved or not, as before page-level review; page revisions are lost. The permissions are left in place (harmless without the routes).
 *
 * @param {{ queryInterface: import('sequelize').QueryInterface }} ctx Umzug migration context.
 * @returns {Promise<void>}
 */
export async function down({ queryInterface: qi }) {
  // Put every scan's latest OCR text back on the scan, approved or not, as it was before page-level review.
  if (await tableExists(qi, 'OcrPages')) {
    const [rows] = await qi.sequelize.query(`
      SELECT p.fileId, p.text FROM OcrPages p JOIN ItemFiles f ON f.id = p.fileId AND f.ocrRun = p.run
      ORDER BY p.fileId, p.pageNumber`);
    const byFile = new Map();
    for (const r of rows) byFile.set(r.fileId, [...(byFile.get(r.fileId) || []), r.text || '']);
    for (const [fileId, texts] of byFile)
      await qi.sequelize.query('UPDATE ItemFiles SET ocrText = :text WHERE id = :fileId', {
        replacements: { fileId, text: texts.join('\n\f\n').trim() || null },
      });
  }
  for (const name of [...NEW_MODELS].reverse()) {
    const table = models[name].getTableName();
    if (await tableExists(qi, table)) await qi.dropTable(table);
  }
  const files = await qi.describeTable('ItemFiles');
  for (const col of ['ocrRun', 'qaStatus']) {
    if (!files[col]) continue;
    // A column with a default has a default constraint that must go first.
    await qi.sequelize.query(`
      DECLARE @c NVARCHAR(256) = (SELECT d.name FROM sys.default_constraints d
        JOIN sys.columns c ON c.default_object_id = d.object_id
        WHERE d.parent_object_id = OBJECT_ID('ItemFiles') AND c.name = '${col}');
      IF @c IS NOT NULL EXEC('ALTER TABLE ItemFiles DROP CONSTRAINT ' + @c);`);
    await qi.removeColumn('ItemFiles', col);
  }
}
