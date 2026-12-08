/**
 * HTTP server entry point for the MARMS API (`npm start`).
 *
 * Verifies the database connection before accepting traffic, starts listening on the configured port, picks up any
 * scans whose processing was interrupted, checks free disk space every hour and installs graceful shutdown handlers
 * for SIGTERM and SIGINT. Unhandled promise rejections are reported to the error-tracking service instead of
 * crashing silently.
 *
 * @author Kwasi Adabo Boakye
 */

import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { sequelize } from './database/models/index.js';
import { createApp } from './app.js';
import { resumeUnfinished } from './services/processing.service.js';
import { checkDiskCapacity } from './services/disk.service.js';
import { captureException } from './services/errorTracking.service.js';
import { closingTimeAlert } from './modules/safeguarding/safeguarding.service.js';

process.on('unhandledRejection', (err) => captureException(err, { source: 'unhandledRejection' }));

await sequelize.authenticate();
const app = createApp();
const server = app.listen(env.PORT, () =>
  logger.info(`MARMS API listening on http://localhost:${env.PORT} (docs at /api/v1/docs)`),
);
const resumed = await resumeUnfinished();
if (resumed) logger.info({ resumed }, 'Resumed processing of scans interrupted by the last shutdown');
const diskTimer = setInterval(
  () => checkDiskCapacity().catch((err) => logger.warn({ err: err.message }, 'Disk space check failed')),
  3600_000,
);
diskTimer.unref();
// After closing time, tell the desk staff once a day about records still out.
const closingTimer = setInterval(
  () => closingTimeAlert().catch((err) => logger.warn({ err: err.message }, 'Closing-time check failed')),
  300_000,
);
closingTimer.unref();

/**
 * Stops the server gracefully when the process receives a termination signal.
 *
 * New connections are refused immediately; in-flight requests are allowed to finish, after which the database pool
 * is closed and the process exits with code 0. If shutdown has not completed within ten seconds the process is
 * forced to exit with code 1 so that orchestrators such as Docker do not wait indefinitely.
 *
 * @param {string} signal Name of the signal received, for example "SIGTERM"; recorded in the log.
 * @returns {Promise<void>}
 */
const shutdown = async (signal) => {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await sequelize.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
