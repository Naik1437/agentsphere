-- Least-privilege "system" role: BYPASSRLS but NOT superuser/owner (cannot create roles, alter schema or touch migrations).
-- Used only for pre-authentication lookups, the recovery sweeper, cross-tenant audit writes and audited platform-admin exceptions.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'agentsphere_system') THEN
    CREATE ROLE agentsphere_system LOGIN NOSUPERUSER BYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO agentsphere_system;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO agentsphere_system;
REVOKE ALL ON "_prisma_migrations" FROM agentsphere_system;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO agentsphere_system;
-- audit records are append-only by privilege as well as by trigger
REVOKE UPDATE, DELETE ON "AuditLog" FROM agentsphere_app, agentsphere_system;
