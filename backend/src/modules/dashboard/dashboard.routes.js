/**
 * The staff dashboard, mounted at /api/v1/dashboard ("dashboard.view").
 *
 * GET / returns the number of items at each stage and, depending on the person's permissions, the work waiting for
 * them: items to catalogue (including items returned for changes), items to scan, items awaiting approval, requests
 * waiting for an answer, today's reading-room visits and scans whose processing failed.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { Op } from 'sequelize';
import { models, sequelize } from '../../database/models/index.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';

const router = Router();
router.use(authenticate, requirePermission('dashboard.view'));

const ITEM_ATTRS = ['id', 'referenceCode', 'title', 'itemType', 'status', 'returnNote', 'updatedAt'];

/**
 * Lists up to eight items in the given statuses, the longest waiting first.
 *
 * @param {string[]} statuses Statuses to include.
 * @returns {Promise<object[]>}
 */
const queue = (statuses) =>
  models.Item.findAll({ where: { status: statuses }, attributes: ITEM_ATTRS, order: [['updatedAt', 'ASC']], limit: 8 });

/**
 * @openapi
 * /dashboard:
 *   get: { tags: [Dashboard], summary: Item counts and the work waiting for the signed-in staff member, responses: { 200: { description: Dashboard } } }
 */
router.get('/', async (req, res) => {
  const can = (p) => req.user.permissions.has(p);
  const counts = await models.Item.findAll({
    attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
    group: ['status'],
    raw: true,
  });
  const data = { itemCounts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])), queues: {} };
  if (can('items.catalogue')) data.queues.cataloguing = await queue(['registered', 'cataloguing']);
  if (can('files.upload')) data.queues.digitisation = await queue(['digitisation']);
  if (can('items.approve')) data.queues.approval = await queue(['awaiting_approval']);
  if (can('files.manage'))
    data.failedScans = await models.ItemFile.count({ where: { status: ['failed', 'quarantined'], deletedAt: null } });
  if (can('accessions.create') || can('accessions.approve')) {
    const rows = await models.Accession.findAll({
      where: { status: ['draft', 'submitted', 'queried', 'approved'] },
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      group: ['status'],
      raw: true,
    });
    data.accessions = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  }
  if (['av.manage', 'av.transcribe', 'av.translate', 'av.review'].some(can)) {
    const me = req.user.id;
    const [mine, toReview, unassigned] = await Promise.all([
      models.Recording.count({
        where: {
          [Op.or]: [
            { status: 'transcription', transcriberId: me },
            { status: 'translation', translatorId: me },
          ],
        },
      }),
      can('av.review')
        ? models.Recording.count({
            where: {
              [Op.or]: [
                {
                  status: 'transcription_review',
                  [Op.or]: [{ transcriberId: { [Op.ne]: me } }, { transcriberId: null }],
                },
                { status: 'translation_review', [Op.or]: [{ translatorId: { [Op.ne]: me } }, { translatorId: null }] },
              ],
            },
          })
        : null,
      can('av.manage') ? models.Recording.count({ where: { status: 'awaiting_transcriber' } }) : null,
    ]);
    data.recordings = { mine, toReview, unassigned };
  }
  if (can('requests.manage')) {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86400_000);
    const [open, visits] = await Promise.all([
      models.Request.findAll({
        where: { status: 'submitted' },
        attributes: ['type', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
        group: ['type'],
        raw: true,
      }),
      models.Request.findAll({
        where: { type: 'visit', status: 'approved', scheduledFor: { [Op.gte]: start, [Op.lt]: end } },
        attributes: ['id', 'referenceNumber', 'scheduledFor'],
        include: [{ model: models.User, as: 'requester', attributes: ['id', 'fullName'] }],
        order: [['scheduledFor', 'ASC']],
      }),
    ]);
    data.openRequests = Object.fromEntries(open.map((o) => [o.type, Number(o.n)]));
    data.todaysVisits = visits;
  }
  res.json({ data });
});

export default router;
