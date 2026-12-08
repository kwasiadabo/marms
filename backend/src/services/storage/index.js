/**
 * Entry point to file storage.
 *
 * Files are kept on the local file system under STORAGE_LOCAL_ROOT (a mounted volume in Docker). Storage keys are
 * opaque, are never returned to clients and follow the layout <area>/<yyyy>/<mm>/<uuid>/<safe-name>, so files are
 * delivered only through routes that check access first.
 *
 * @author Kwasi Adabo Boakye
 */

import crypto from 'node:crypto';
import { createLocalDriver } from './local.driver.js';

export const storage = createLocalDriver();

/**
 * Creates a new, unique storage key for a file.
 *
 * The original name is reduced to safe characters and its last 120 characters are kept, so the key stays readable
 * for administrators without allowing path tricks.
 *
 * @param {string} area Top-level area, for example "scans" or "copies".
 * @param {string} [filename='object'] Original file name.
 * @returns {string} The storage key.
 */
export function buildKey(area, filename = 'object') {
  const now = new Date();
  const safe =
    filename
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '_')
      .slice(-120) || 'object';
  return `${area}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}/${safe}`;
}
