/**
 * Tests for the command-line script that creates or resets the initial administrator (`npm run admin:reset`): it
 * must give the account the Administrator role and a working temporary password, and a second run must replace that
 * password and end the account's sessions. A throwaway address is used so the seeded administrator is untouched.
 *
 * @author Kwasi Adabo Boakye
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, uniq } from './helpers.js';

const run = promisify(execFile);

/**
 * Runs the reset script for an address and returns the temporary password it prints.
 *
 * @param {string} email The administrator's address.
 * @returns {Promise<string>} The temporary password.
 */
async function resetAdmin(email) {
  const { stdout } = await run('node', ['scripts/reset-admin.mjs', '--email', email], { env: process.env });
  const password = /\(shown once\): (\S+)/.exec(stdout)?.[1];
  expect(password).toBeTruthy();
  return password;
}

const login = (email, password) => request(app).post('/api/v1/auth/login').send({ email, password });

describe('npm run admin:reset', () => {
  it('creates an administrator who can sign in, and a second run replaces the password', async () => {
    const email = `${uniq('admin').toLowerCase()}@marms.local`;
    const first = await resetAdmin(email);
    const res = await login(email, first);
    expect(res.status).toBe(200);
    expect(res.body.data.user.roles).toContain('administrator');
    expect(res.body.data.user.mustChangePassword).toBe(true);

    const second = await resetAdmin(email);
    expect(second).not.toBe(first);
    expect((await login(email, first)).status).not.toBe(200);
    expect((await login(email, second)).status).toBe(200);
  });
});
