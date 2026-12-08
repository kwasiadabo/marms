/**
 * Vitest configuration for the backend test suite.
 *
 * Tests run against a separate SQL Server database (marms_test) that is rebuilt from the migrations and seeders
 * before every run. Files are stored in a separate test folder, malware scanning and OCR are switched off, emails are
 * not sent, and test files run one after another because they share the database.
 *
 * @author Kwasi Adabo Boakye
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./tests/globalSetup.js'],
    setupFiles: ['./tests/setupEnv.js'],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 120000,
    env: {
      NODE_ENV: 'test',
      DB_NAME: 'marms_test',
      STORAGE_LOCAL_ROOT: './storage-test',
      SEED_DEMO_DATA: 'true',
      CLAMAV_ENABLED: 'false',
      OCR_ENABLED: 'false',
    },
  },
});
