/*
  Least-privilege SQL Server logins for MARMS.
  Run as a DBA after the database exists. Replace the passwords with values from your secret store.

  - marms_migrator: used ONLY to run migrations (db:migrate) during deployments.
  - marms_app:      used by the API at runtime. It can read and write data but cannot
                     change the schema, cannot alter or disable triggers, and cannot UPDATE or DELETE
                     audit evidence.
*/
USE [master];
IF SUSER_ID('marms_migrator') IS NULL CREATE LOGIN [marms_migrator] WITH PASSWORD = N'<migrator-password>', CHECK_POLICY = ON;
IF SUSER_ID('marms_app') IS NULL CREATE LOGIN [marms_app] WITH PASSWORD = N'<app-password>', CHECK_POLICY = ON;
GO
USE [marms];
IF USER_ID('marms_migrator') IS NULL CREATE USER [marms_migrator] FOR LOGIN [marms_migrator];
IF USER_ID('marms_app') IS NULL CREATE USER [marms_app] FOR LOGIN [marms_app];
GO
-- Migrator: schema changes and data, no server-level rights.
ALTER ROLE db_ddladmin ADD MEMBER [marms_migrator];
ALTER ROLE db_datareader ADD MEMBER [marms_migrator];
ALTER ROLE db_datawriter ADD MEMBER [marms_migrator];
GO
-- Runtime application: data access only.
ALTER ROLE db_datareader ADD MEMBER [marms_app];
ALTER ROLE db_datawriter ADD MEMBER [marms_app];
DENY ALTER ON SCHEMA::dbo TO [marms_app];
DENY CREATE TABLE, CREATE PROCEDURE, CREATE FUNCTION, CREATE VIEW TO [marms_app];
-- Audit evidence is append-only for the application (the trigger enforces the same rule).
DENY UPDATE, DELETE ON OBJECT::dbo.AuditEvents TO [marms_app];
-- Item history is evidence too.
DENY UPDATE, DELETE ON OBJECT::dbo.ItemEvents TO [marms_app];
GO
/* Verify (should fail with a permission error):
   EXECUTE AS USER = 'marms_app'; DELETE FROM dbo.AuditEvents WHERE 1 = 0; REVERT; */
