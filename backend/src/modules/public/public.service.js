/**
 * What the public portal may show, and finding-aid search.
 *
 * Only available (released) records whose access is not "staff only" are visible. Descriptions of open, closed and
 * restricted records are public; digitised images are shown only for open records, and only to staff or to a
 * signed-in searcher with a ticket or pass valid that day (see imageAccess in the search room service). Internal
 * notes, acquisition details and locations are never sent to the public.
 *
 * Search matches every word the person typed (in any order) in the reference, title, creator, place, subjects and
 * description, and also in the approved OCR text of open scans, so words inside a scanned document are found too.
 *
 * @author Kwasi Adabo Boakye
 */

import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { notFound } from '../../utils/errors.js';
import { containsPattern, searchWords } from '../../utils/search.js';

export const PUBLIC_WHERE = { status: 'published', accessLevel: { [Op.ne]: 'staff_only' } };

// Catalogue fields the public may see.
const PUBLIC_FIELDS = [
  'id',
  'referenceCode',
  'itemType',
  'title',
  'creator',
  'publisher',
  'placeOfPublication',
  'dateExpression',
  'yearStart',
  'yearEnd',
  'language',
  'subjects',
  'description',
  'extent',
  'callNumber',
  'identifier',
  'rightsStatement',
  'accessLevel',
  'closedUntil',
  'archivalReference',
  'volumes',
  'remarks',
  'court',
  'caseNumber',
  'plaintiff',
  'defendant',
  'caseNature',
  'stool',
  'division',
  'copiesAllowed',
  'publishedAt',
];
const LIST_FIELDS = [
  'id',
  'referenceCode',
  'archivalReference',
  'itemType',
  'title',
  'creator',
  'dateExpression',
  'yearStart',
  'accessLevel',
  'publishedAt',
];

// SQL that is true when an item is open and has at least one ready scan. Column names come from the models.
const HAS_OPEN_SCANS = `([Item].[accessLevel] = N'open' AND EXISTS (SELECT 1 FROM [ItemFiles] AS f WHERE f.[itemId] = [Item].[id] AND f.[deletedAt] IS NULL AND f.[status] = N'ready'))`;

/**
 * Builds the conditions for a public search.
 *
 * @param {object} q Validated query: q, itemType, language, yearFrom, yearTo, hasScans.
 * @param {{ ignoreType?: boolean }} [options] Leave out the type filter, for counting results per type.
 * @returns {object} Sequelize where clause.
 */
function buildWhere(q, { ignoreType = false } = {}) {
  const and = [PUBLIC_WHERE];
  for (const w of searchWords(q.q)) {
    const pattern = containsPattern(w);
    const like = { [Op.like]: pattern };
    const inOcr = sequelize.literal(
      `([Item].[accessLevel] = N'open' AND EXISTS (SELECT 1 FROM [ItemFiles] AS f WHERE f.[itemId] = [Item].[id] AND f.[deletedAt] IS NULL AND f.[status] = N'ready' AND f.[ocrText] LIKE ${sequelize.escape(pattern)}))`,
    );
    and.push({
      [Op.or]: [
        { referenceCode: like },
        { title: like },
        { creator: like },
        { publisher: like },
        { placeOfPublication: like },
        { subjects: like },
        { description: like },
        { callNumber: like },
        inOcr,
      ],
    });
  }
  if (q.itemType && !ignoreType) and.push({ itemType: q.itemType });
  if (q.language) and.push({ language: { [Op.like]: containsPattern(q.language) } });
  if (q.yearFrom)
    and.push({
      [Op.or]: [{ yearEnd: { [Op.gte]: q.yearFrom } }, { yearEnd: null, yearStart: { [Op.gte]: q.yearFrom } }],
    });
  if (q.yearTo) and.push({ yearStart: { [Op.lte]: q.yearTo } });
  if (q.hasScans) and.push(sequelize.literal(HAS_OPEN_SCANS));
  return { [Op.and]: and };
}

/**
 * Returns the first thumbnail of each open item that has scans, for search results and lists.
 *
 * @param {object[]} rows Items (with id and accessLevel).
 * @returns {Promise<Record<string, { fileId: string, scanCount: number }>>}
 */
async function scanSummaries(rows) {
  const ids = rows.filter((r) => r.accessLevel === 'open').map((r) => r.id);
  if (!ids.length) return {};
  const files = await models.ItemFile.findAll({
    where: { itemId: ids, deletedAt: null, status: 'ready' },
    attributes: ['id', 'itemId', 'sequence', 'thumbnailKey'],
    order: [
      ['sequence', 'ASC'],
      ['createdAt', 'ASC'],
    ],
  });
  const out = {};
  for (const f of files) {
    const entry = (out[f.itemId] ??= { thumbnailFileId: null, scanCount: 0 });
    entry.scanCount += 1;
    if (!entry.thumbnailFileId && f.thumbnailKey) entry.thumbnailFileId = f.id;
  }
  return out;
}

/**
 * Searches the public catalogue.
 *
 * @param {object} q Validated query: q, itemType, language, yearFrom, yearTo, hasScans, sort, page, pageSize.
 * @returns {Promise<{ rows: object[], count: number, typeCounts: Record<string, number> }>}
 */
export async function searchCatalogue(q) {
  const where = buildWhere(q);
  const words = searchWords(q.q);
  const orders = {
    newest: [['publishedAt', 'DESC']],
    title: [['title', 'ASC']],
    year_asc: [
      [sequelize.literal('CASE WHEN [Item].[yearStart] IS NULL THEN 1 ELSE 0 END'), 'ASC'],
      ['yearStart', 'ASC'],
    ],
    year_desc: [['yearStart', 'DESC']],
  };
  // Relevance: items whose title contains the first word come first, then the most recently published.
  const relevance = words.length
    ? [
        [
          sequelize.literal(
            `CASE WHEN [Item].[title] LIKE ${sequelize.escape(containsPattern(words[0]))} THEN 0 ELSE 1 END`,
          ),
          'ASC',
        ],
        ['publishedAt', 'DESC'],
      ]
    : [['publishedAt', 'DESC']];
  const [result, types] = await Promise.all([
    models.Item.findAndCountAll({
      where,
      attributes: LIST_FIELDS,
      order: [...(orders[q.sort] || relevance), ['id', 'ASC']],
      limit: q.pageSize,
      offset: (q.page - 1) * q.pageSize,
    }),
    models.Item.findAll({
      where: buildWhere(q, { ignoreType: true }),
      attributes: ['itemType', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      group: ['itemType'],
      raw: true,
    }),
  ]);
  const scans = await scanSummaries(result.rows);
  return {
    rows: result.rows.map((r) => ({ ...r.toJSON(), ...(scans[r.id] || { thumbnailFileId: null, scanCount: 0 }) })),
    count: result.count,
    typeCounts: Object.fromEntries(types.map((t) => [t.itemType, Number(t.n)])),
  };
}

/**
 * Loads an item the public may see, or fails with 404 (the same answer whether the item does not exist or is not
 * public, so the portal does not reveal unpublished items).
 *
 * @param {string} id Identifier of the item.
 * @param {string[]} [attributes] Fields to load.
 * @returns {Promise<object>}
 */
export async function getPublicItemOr404(id, attributes = PUBLIC_FIELDS) {
  const item = await models.Item.findOne({ where: { id, ...PUBLIC_WHERE }, attributes });
  if (!item) throw notFound('Item');
  return item;
}

/**
 * Returns a public item with its scans (only for open items) and what can be requested.
 *
 * @param {string} id Identifier of the item.
 * @returns {Promise<object>}
 */
export async function getPublicItem(id) {
  const item = await getPublicItemOr404(id);
  const files = await models.ItemFile.findAll({
    where: { itemId: id, deletedAt: null, status: 'ready' },
    attributes: [
      'id',
      'sequence',
      'label',
      'mediaType',
      'pageCount',
      'width',
      'height',
      'thumbnailKey',
      'ocrStatus',
      'ocrText',
    ],
    order: [
      ['sequence', 'ASC'],
      ['createdAt', 'ASC'],
    ],
  });
  return {
    ...item.toJSON(),
    scanCount: files.length,
    // Every ready scan; the route shows them only to those allowed to see the record's images.
    files: files.length
      ? files.map((f) => ({
          id: f.id,
          sequence: f.sequence,
          label: f.label,
          mediaType: f.mediaType,
          pageCount: f.pageCount,
          width: f.width,
          height: f.height,
          hasThumbnail: Boolean(f.thumbnailKey),
          hasText: Boolean(f.ocrText),
        }))
      : [],
    canRequestVisit: true,
    canRequestCopy: item.copiesAllowed,
  };
}

/**
 * Loads a ready scan of a record in the public finding aids, with the record's access, so the route can decide
 * whether the viewer may see it. Fails with 404 otherwise.
 *
 * @param {string} fileId Identifier of the scan.
 * @returns {Promise<object>}
 */
export async function getPublicFileOr404(fileId) {
  const file = await models.ItemFile.findOne({
    where: { id: fileId, deletedAt: null, status: 'ready' },
    include: [
      { model: models.Item, as: 'item', attributes: ['id', 'accessLevel', 'closedUntil'], where: PUBLIC_WHERE },
    ],
  });
  if (!file) throw notFound('File');
  return file;
}

/**
 * Figures and recent items for the portal's home page.
 *
 * @returns {Promise<{ itemCount: number, scannedCount: number, typeCounts: Record<string, number>, recent: object[] }>}
 */
export async function portalSummary() {
  const [itemCount, scannedCount, types, recent] = await Promise.all([
    models.Item.count({ where: PUBLIC_WHERE }),
    models.Item.count({ where: { [Op.and]: [PUBLIC_WHERE, sequelize.literal(HAS_OPEN_SCANS)] } }),
    models.Item.findAll({
      where: PUBLIC_WHERE,
      attributes: ['itemType', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      group: ['itemType'],
      raw: true,
    }),
    models.Item.findAll({ where: PUBLIC_WHERE, attributes: LIST_FIELDS, order: [['publishedAt', 'DESC']], limit: 6 }),
  ]);
  const scans = await scanSummaries(recent);
  return {
    itemCount,
    scannedCount,
    typeCounts: Object.fromEntries(types.map((t) => [t.itemType, Number(t.n)])),
    recent: recent.map((r) => ({ ...r.toJSON(), ...(scans[r.id] || { thumbnailFileId: null, scanCount: 0 }) })),
  };
}
