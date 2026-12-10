/**
 * Loads, validates and exports the runtime configuration.
 *
 * Every environment variable the backend uses is declared once in a Zod schema with its type and safe default, so
 * the rest of the code reads typed values from `env` instead of `process.env`.
 *
 * The process exits at start-up when the configuration is invalid. In production it also refuses to start with
 * insecure settings: placeholder or short JWT secrets, identical access and refresh secrets, non-secure cookies,
 * demo data enabled, malware scanning switched off, or the development database password published in this
 * repository.
 *
 * @author Kwasi Adabo Boakye
 */

import 'dotenv/config';
import { z } from 'zod';

const bool = z.union([z.boolean(), z.string()]).transform((v) => v === true || v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4301),
  APP_NAME: z.string().default('MARMS'),
  PUBLIC_APP_URL: z.string().url().default('http://localhost:5192'),
  CORS_ORIGINS: z.string().default('http://localhost:5192'),
  TRUST_PROXY: bool.default(false),

  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().default(1440),
  DB_NAME: z.string().default('marms'),
  DB_USER: z.string(),
  DB_PASSWORD: z.string(),
  DB_ENCRYPT: bool.default(false),
  DB_TRUST_SERVER_CERT: bool.default(true),
  DB_LOGGING: bool.default(false),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  // Seals the audit trail hash chain (HMAC key). Held outside the database so that a party who can write the audit
  // table but not read this key cannot forge a consistent chain.
  AUDIT_HMAC_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_MIN: z.coerce.number().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(7),
  COOKIE_SECURE: bool.default(false),
  COOKIE_DOMAIN: z.string().optional().default(''),

  // Scans and copies are kept on the local disk (a mounted volume in Docker). Back this folder up with the database.
  STORAGE_LOCAL_ROOT: z.string().default('./storage-local'),
  MAX_UPLOAD_MB: z.coerce.number().default(500),
  // Recordings: the largest video or sound file accepted, and the largest sent to the malware scanner (clamd refuses
  // streams above its StreamMaxLength; larger recordings are accepted only when their content is audio or video).
  AV_MAX_UPLOAD_MB: z.coerce.number().default(2048),
  AV_SCAN_MAX_MB: z.coerce.number().default(100),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1030),
  SMTP_SECURE: bool.default(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASSWORD: z.string().optional().default(''),
  MAIL_FROM: z.string().default('Manhyia Archives <no-reply@localhost>'),

  CLAMAV_ENABLED: bool.default(false),
  CLAMAV_HOST: z.string().default('localhost'),
  CLAMAV_PORT: z.coerce.number().default(3312),
  OCR_ENABLED: bool.default(true),
  // Scans processed at once (malware scan, thumbnail and OCR) inside the API process. Each uses about one CPU core.
  PROCESSING_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  TESSERACT_PATH: z.string().default('tesseract'),
  OCR_SERVICE_URL: z.string().url().optional(),
  OCR_SERVICE_TOKEN: z.string().optional(),
  ERROR_WEBHOOK_URL: z.string().url().optional(),
  // Interactive API documentation. Defaults to on in development and off in production (it maps every endpoint).
  SWAGGER_ENABLED: bool.optional(),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(5).max(10000).default(20),
  DISK_FREE_ALERT_PERCENT: z.coerce.number().min(1).max(90).default(10),

  SEED_ADMIN_EMAIL: z.string().email().default('admin@marms.local'),
  // Required only when the seeder creates the initial administrator. Never defaulted.
  SEED_ADMIN_PASSWORD: z.string().min(12, 'SEED_ADMIN_PASSWORD must be at least 12 characters').optional(),
  SEED_DEMO_DATA: bool.default(true),
  LOG_LEVEL: z.string().default('info'),
  // "json" or "pretty"; unset, logs are pretty in development and JSON in production. Containers set json because
  // their images leave out the development-only pretty printer.
  LOG_FORMAT: z.enum(['json', 'pretty']).optional(),
});

// An empty value (for example OCR_SERVICE_URL= in .env) means the setting is not used, so its default applies.
const parsed = schema.safeParse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')));
if (!parsed.success) {
  console.error('Invalid environment configuration:', z.treeifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
env.SWAGGER_ENABLED ??= env.NODE_ENV !== 'production';

// Production safety checks: refuse to start with placeholder or insecure configuration.
if (env.NODE_ENV === 'production') {
  const problems = [];
  const placeholder = /change-?me|placeholder|example|<.*>/i;
  for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'AUDIT_HMAC_SECRET']) {
    if (placeholder.test(env[k]) || env[k].length < 48)
      problems.push(`${k} must be a unique random value of at least 48 characters`);
  }
  const secrets = [env.JWT_ACCESS_SECRET, env.JWT_REFRESH_SECRET, env.AUDIT_HMAC_SECRET];
  if (new Set(secrets).size !== secrets.length)
    problems.push('JWT_ACCESS_SECRET, JWT_REFRESH_SECRET and AUDIT_HMAC_SECRET must each differ');
  // The database connection must be encrypted in production, not only on an isolated network.
  if (!env.DB_ENCRYPT) problems.push('DB_ENCRYPT must be true (encrypt the database connection)');
  if (!env.COOKIE_SECURE) problems.push('COOKIE_SECURE must be true (serve over HTTPS)');
  if (env.SEED_DEMO_DATA) problems.push('SEED_DEMO_DATA must be false');
  // Without a scanner, scans are marked as skipped and could be approved for the portal unscanned.
  if (!env.CLAMAV_ENABLED) problems.push('CLAMAV_ENABLED must be true (scans must be checked for malware)');
  if (placeholder.test(env.DB_PASSWORD)) problems.push('DB_PASSWORD looks like a placeholder');
  // The credential published in this repository for local development must never reach production.
  if (env.DB_PASSWORD === 'Marms_Dev#2026') problems.push('DB_PASSWORD is the published development password');
  if (env.SEED_ADMIN_PASSWORD && /changeme/i.test(env.SEED_ADMIN_PASSWORD.replace(/\W/g, '')))
    problems.push('SEED_ADMIN_PASSWORD must not be a well-known default');
  if (problems.length) {
    console.error(`Refusing to start in production:\n - ${problems.join('\n - ')}`);
    process.exit(1);
  }
}
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
