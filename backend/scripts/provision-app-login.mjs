/**
 * Creates or updates the least-privilege SQL Server login the API uses at runtime (`node
 * scripts/provision-app-login.mjs`). Run by the deployment's migrate step, connected as an administrator (DB_USER
 * and DB_PASSWORD are the SQL Server administrator's), after the migrations, so the audit tables exist.
 *
 * APP_DB_USER and APP_DB_PASSWORD name the runtime login. The login is created if missing, and its password is set
 * on every run, so changing APP_DB_PASSWORD and redeploying rotates it. The grants match
 * infrastructure/scripts/db-least-privilege.sql: the login reads and writes data, cannot change the schema, and
 * cannot update or delete audit evidence (AuditEvents, ItemEvents).
 *
 * @author Kwasi Adabo Boakye
 */

import { env } from '../src/config/env.js';
import { buildSequelize } from '../src/config/database.js';

const login = process.env.APP_DB_USER || '';
const password = process.env.APP_DB_PASSWORD || '';

if (!/^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(login)) {
  console.error('APP_DB_USER must be 3-64 letters, digits or underscores, starting with a letter');
  process.exit(1);
}
if (login.toLowerCase() === 'sa' || login === env.DB_USER) {
  console.error('APP_DB_USER must be a separate login, not the administrator the migrations run as');
  process.exit(1);
}
if (password.length < 12) {
  console.error('APP_DB_PASSWORD must be at least 12 characters');
  process.exit(1);
}

/** Quotes a value as an N'…' SQL string literal. */
const literal = (v) => `N'${v.replace(/'/g, "''")}'`;
const database = env.DB_NAME.replace(/[^A-Za-z0-9_]/g, '');

const master = buildSequelize('master');
try {
  await master.query(
    `IF SUSER_ID(${literal(login)}) IS NULL
       CREATE LOGIN [${login}] WITH PASSWORD = ${literal(password)}, CHECK_POLICY = ON, DEFAULT_DATABASE = [${database}];
     ELSE
       ALTER LOGIN [${login}] WITH PASSWORD = ${literal(password)};`,
  );
} finally {
  await master.close();
}

const db = buildSequelize(database);
try {
  await db.query(`IF USER_ID(${literal(login)}) IS NULL CREATE USER [${login}] FOR LOGIN [${login}];`);
  await db.query(`ALTER ROLE db_datareader ADD MEMBER [${login}];`);
  await db.query(`ALTER ROLE db_datawriter ADD MEMBER [${login}];`);
  await db.query(`DENY ALTER ON SCHEMA::dbo TO [${login}];`);
  await db.query(`DENY CREATE TABLE, CREATE PROCEDURE, CREATE FUNCTION, CREATE VIEW TO [${login}];`);
  // Audit evidence and record history are append-only for the application (triggers enforce the same rule).
  await db.query(`DENY UPDATE, DELETE ON OBJECT::dbo.AuditEvents TO [${login}];`);
  await db.query(`DENY UPDATE, DELETE ON OBJECT::dbo.ItemEvents TO [${login}];`);
} finally {
  await db.close();
}
console.log(`Runtime login ${login} is ready on ${database}`);
process.exit(0);
