/**
 * Seeder: the initial administrator and the demonstration accounts.
 *
 * The initial administrator always starts with a temporary password that must be changed at first sign-in; if
 * SEED_ADMIN_PASSWORD is not supplied, a random password is generated and printed once. Demonstration accounts, one
 * per role, are created only in development and test when SEED_DEMO_DATA is enabled, never in production. They use
 * @marms.local addresses, which cannot receive real email.
 *
 * @author Kwasi Adabo Boakye
 */

import crypto from 'node:crypto';
import { models } from '../models/index.js';
import { env } from '../../config/env.js';
import { hashPassword } from '../../modules/auth/auth.service.js';

const DEMO_USERS = [
  ['senior.archivist@marms.local', 'Ama Mensah', 'senior_archivist', 'staff'],
  ['archivist@marms.local', 'Kofi Boateng', 'archivist', 'staff'],
  ['digitisation@marms.local', 'Yaw Owusu', 'digitisation_officer', 'staff'],
  ['attendant@marms.local', 'Abena Serwaa', 'search_room_attendant', 'staff'],
  ['cashier@marms.local', 'Kojo Antwi', 'cashier', 'staff'],
  ['transcriber@marms.local', 'Afia Pokuaa', 'transcriber', 'staff'],
  ['translator@marms.local', 'Kwabena Agyei', 'translator', 'staff'],
  ['management@marms.local', 'Adwoa Frimpong', 'management', 'staff'],
  ['searcher@marms.local', 'Esi Quaye', 'searcher', 'member'],
];

/**
 * Creates the initial administrator and, where allowed, the demonstration accounts.
 *
 * @returns {Promise<void>}
 */
export async function up() {
  const roles = Object.fromEntries((await models.Role.findAll()).map((r) => [r.code, r.id]));
  let password = env.SEED_ADMIN_PASSWORD;
  if (!password && !(await models.User.findOne({ where: { email: env.SEED_ADMIN_EMAIL } }))) {
    password = `${crypto.randomBytes(12).toString('base64url')}9a`;
    console.log(`\nInitial administrator ${env.SEED_ADMIN_EMAIL} temporary password (shown once): ${password}\n`);
  }
  const hash = password ? await hashPassword(password) : null;

  /**
   * Creates a user if no account with the email exists, and makes sure the user holds the given role.
   *
   * @param {string} email Sign-in email address.
   * @param {string} fullName Display name.
   * @param {string} roleCode Role to assign.
   * @param {string} userType "staff" or "member".
   * @param {boolean} [mustChange=false] Whether the password must be changed at first sign-in.
   * @returns {Promise<void>}
   */
  const ensure = async (email, fullName, roleCode, userType, mustChange = false) => {
    const [user] = await models.User.findOrCreate({
      where: { email },
      defaults: {
        email,
        fullName,
        passwordHash: hash,
        status: 'active',
        emailVerifiedAt: new Date(),
        userType,
        mustChangePassword: mustChange,
      },
    });
    await models.UserRole.findOrCreate({
      where: { userId: user.id, roleId: roles[roleCode] },
      defaults: { userId: user.id, roleId: roles[roleCode] },
    });
  };
  await ensure(env.SEED_ADMIN_EMAIL, 'System Administrator', 'administrator', 'staff', env.NODE_ENV !== 'test');
  if (env.SEED_DEMO_DATA && env.NODE_ENV !== 'production') {
    for (const [email, name, role, type] of DEMO_USERS) await ensure(email, name, role, type);
  }
}

/**
 * Intentionally does nothing: accounts may already be referenced by items, requests and audit events.
 *
 * @returns {Promise<void>}
 */
export async function down() {}
