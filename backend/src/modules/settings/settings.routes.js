/**
 * HTTP routes for institutional settings, mounted at /api/v1/settings.
 *
 * - GET /public returns the non-sensitive settings the portal needs (name, address, time zone, registration,
 *   reading-room and copy notices, privacy notice), without an account.
 * - GET / lists every setting with its default, current value and description ("settings.manage").
 * - PUT /:key changes a setting ("settings.manage"). The value must have the same type as the default. The change
 *   is audited as sensitive with an optional reason and applies within 30 seconds.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import { z } from 'zod';
import { models, sequelize } from '../../database/models/index.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { badRequest } from '../../utils/errors.js';
import { audit } from '../../services/audit.service.js';
import { DEFAULT_SETTINGS, clearSettingsCache } from '../../services/settings.service.js';

const router = Router();

/**
 * @openapi
 * /settings/public:
 *   get: { tags: [Settings], security: [], summary: Non-sensitive settings needed by the public portal, responses: { 200: { description: Settings } } }
 */
router.get('/public', async (req, res) => {
  const keys = [
    'institution.name',
    'institution.tagline',
    'institution.address',
    'institution.contactEmail',
    'institution.byline',
    'institution.timezone',
    'security.publicRegistration',
    'security.idleTimeoutMinutes',
    'readingRoom.openingHours',
    'readingRoom.maxItemsPerVisit',
    'readingRoom.minNoticeDays',
    'copies.feesNotice',
    'privacy.registrationNotice',
    'fees.schedule',
    'searchRoom.maxFilesOut',
    'searchRoom.lastRequestTime',
    'searchRoom.closingTime',
  ];
  const rows = await models.SystemSetting.findAll({ where: { key: keys } });
  const out = Object.fromEntries(keys.map((k) => [k, DEFAULT_SETTINGS[k]?.value]));
  for (const r of rows) out[r.key] = r.value;
  res.json({ data: out });
});

router.use(authenticate, requirePermission('settings.manage'));

/**
 * @openapi
 * /settings:
 *   get: { tags: [Settings], summary: All configurable settings with defaults (settings.manage), responses: { 200: { description: Settings } } }
 */
router.get('/', async (req, res) => {
  const rows = await models.SystemSetting.findAll();
  const stored = new Map(rows.map((r) => [r.key, r]));
  const data = Object.entries(DEFAULT_SETTINGS).map(([key, def]) => {
    const row = stored.get(key);
    return {
      key,
      category: def.category,
      description: def.description,
      defaultValue: def.value,
      value: row ? row.value : def.value,
      isCustomised: Boolean(row),
      updatedAt: row?.updatedAt ?? null,
    };
  });
  res.json({ data });
});

router.put(
  '/:key',
  validate({
    params: z.object({ key: z.string().max(120) }),
    body: z.object({ value: z.any(), reason: z.string().max(1000).optional() }),
  }),
  async (req, res) => {
    const { key } = req.params;
    const def = DEFAULT_SETTINGS[key];
    if (!def) throw badRequest('Unknown setting');
    if (typeof def.value !== typeof req.body.value && !(Array.isArray(def.value) && Array.isArray(req.body.value)))
      throw badRequest(`Setting ${key} expects a ${Array.isArray(def.value) ? 'list' : typeof def.value}`);
    await sequelize.transaction(async (t) => {
      const existing = await models.SystemSetting.findOne({ where: { key }, transaction: t });
      const before = existing ? existing.value : def.value;
      if (existing) await existing.update({ value: req.body.value, updatedById: req.user.id }, { transaction: t });
      else
        await models.SystemSetting.create(
          {
            key,
            category: def.category,
            value: req.body.value,
            description: def.description,
            updatedById: req.user.id,
          },
          { transaction: t },
        );
      await audit(
        {
          action: 'settings.update',
          resourceType: 'SystemSetting',
          resourceId: key,
          before: { value: before },
          after: { value: req.body.value },
          reason: req.body.reason,
          sensitive: true,
        },
        { transaction: t },
      );
    });
    clearSettingsCache();
    res.json({ data: { key, value: req.body.value } });
  },
);

export default router;
