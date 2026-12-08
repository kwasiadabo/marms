/**
 * The versioned API router (/api/v1).
 *
 * `MOUNTS` lists every mount point and its router in one place. The API router is built from it, and the OpenAPI
 * document uses the same list to describe every implemented route, so the routes and the documentation cannot drift
 * apart.
 *
 * @author Kwasi Adabo Boakye
 */

import { Router } from 'express';
import health from '../modules/health/health.routes.js';
import auth from '../modules/auth/auth.routes.js';
import users from '../modules/users/users.routes.js';
import roles from '../modules/roles/roles.routes.js';
import settings from '../modules/settings/settings.routes.js';
import notifications from '../modules/notifications/notifications.routes.js';
import auditRoutes from '../modules/audit/audit.routes.js';
import items from '../modules/items/items.routes.js';
import shelves from '../modules/shelves/shelves.routes.js';
import units from '../modules/units/units.routes.js';
import searchroom from '../modules/searchroom/searchroom.routes.js';
import payments from '../modules/payments/payments.routes.js';
import safeguarding from '../modules/safeguarding/safeguarding.routes.js';
import accessions from '../modules/accessions/accessions.routes.js';
import recordings from '../modules/audiovisual/audiovisual.routes.js';
import digitisation from '../modules/digitisation/digitisation.routes.js';
import ocrRoutes from '../modules/digitisation/ocr.routes.js';
import requests from '../modules/requests/requests.routes.js';
import dashboard from '../modules/dashboard/dashboard.routes.js';
import publicRoutes from '../modules/public/public.routes.js';
import clientErrors from '../modules/client-errors/client-errors.routes.js';

export const MOUNTS = [
  ['/health', health],
  ['/auth', auth],
  ['/users', users],
  ['/roles', roles],
  ['/settings', settings],
  ['/notifications', notifications],
  ['/audit', auditRoutes],
  ['/items', items],
  ['/shelves', shelves],
  ['/units', units],
  ['/searchroom', searchroom],
  ['/payments', payments],
  ['/safeguarding', safeguarding],
  ['/accessions', accessions],
  ['/recordings', recordings],
  ['/digitisation', digitisation],
  ['/ocr', ocrRoutes],
  ['/requests', requests],
  ['/dashboard', dashboard],
  ['/public', publicRoutes],
  ['/client-errors', clientErrors],
];

const router = Router();
for (const [prefix, mountedRouter] of MOUNTS) router.use(prefix, mountedRouter);

export default router;
