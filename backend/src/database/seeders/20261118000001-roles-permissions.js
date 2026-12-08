/**
 * Seeder: permissions and roles.
 *
 * Creates every permission from the permission catalogue and every role with its default permissions. The seeder is
 * idempotent: it only adds permissions and roles that are missing, and it assigns default permissions only to roles
 * it creates itself, so changes an administrator has made to an existing role are never overwritten.
 *
 * @author Kwasi Adabo Boakye
 */

import { models } from '../models/index.js';
import { PERMISSIONS, PERMISSION_DESCRIPTIONS, ROLES } from '../../config/permissions.js';

/**
 * Creates missing permissions and roles and grants each newly created role its default permissions.
 *
 * @returns {Promise<void>}
 * @throws {Error} When a role refers to a permission that is not in the catalogue.
 */
export async function up() {
  const permIds = {};
  for (const [groupName, codes] of Object.entries(PERMISSIONS)) {
    for (const code of codes) {
      const [p] = await models.Permission.findOrCreate({
        where: { code },
        defaults: { code, groupName, description: PERMISSION_DESCRIPTIONS[code] ?? code },
      });
      permIds[code] = p.id;
    }
  }
  for (const [code, def] of Object.entries(ROLES)) {
    const [role, created] = await models.Role.findOrCreate({
      where: { code },
      defaults: {
        code,
        name: def.name,
        description: def.description,
        isSystem: true,
        isSensitive: Boolean(def.sensitive),
      },
    });
    if (!created) continue;
    for (const p of new Set(def.permissions)) {
      if (!permIds[p]) throw new Error(`Unknown permission ${p} in role ${code}`);
      await models.RolePermission.create({ roleId: role.id, permissionId: permIds[p] });
    }
  }
}

/**
 * Intentionally does nothing: roles may already be referenced by accounts and audit events. Use `npm run db:reset`
 * to rebuild a development database from scratch.
 *
 * @returns {Promise<void>}
 */
export async function down() {}
