-- Week 1: auth support and Row Level Security (tenant isolation).
--
-- Roles:
--   * the role that runs migrations owns the tables (javob locally/CI). Owners bypass RLS, which
--     migrations and the SECURITY DEFINER login lookup below rely on, so RLS is ENABLEd, not FORCEd.
--   * javob_app is what the API and worker connect as (DATABASE_URL). It owns nothing, is not a
--     superuser and has no BYPASSRLS, so every policy applies to it. The tenant-isolation e2e test
--     checks this. This migration creates the role without a password if it is missing; give it
--     LOGIN and a password outside migrations (docker/postgres/init, CI step, or by the DB admin).

-- refresh_tokens gets tenant_id like every other tenant-owned table (table is empty everywhere:
-- nothing has been deployed yet).
ALTER TABLE "refresh_tokens" ADD COLUMN "tenant_id" UUID NOT NULL;
-- Set when a token is revoked by rotation; only those get the short reuse leeway.
ALTER TABLE "refresh_tokens" ADD COLUMN "replaced_by_id" UUID;
CREATE INDEX "refresh_tokens_tenant_id_idx" ON "refresh_tokens"("tenant_id");
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===== Hand-written parts Prisma cannot express =====

-- Application role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'javob_app') THEN
    CREATE ROLE javob_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO javob_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO javob_app;
REVOKE ALL ON TABLE "_prisma_migrations" FROM javob_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO javob_app;
-- Tables created by later migrations (run by the same owner) get the same grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO javob_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO javob_app;

-- Current tenant of the transaction: set by PrismaService.withTenant() with
-- set_config('app.tenant_id', <uuid>, true). After a transaction-local set_config the setting
-- reads back as '' rather than NULL, hence NULLIF. No tenant set -> NULL -> no rows match.
CREATE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

-- Tenants: a session sees and creates only the tenant it is scoped to.
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "tenants"
  USING ("id" = app_current_tenant())
  WITH CHECK ("id" = app_current_tenant());

-- Every tenant-owned table: same policy on tenant_id.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'refresh_tokens', 'channels', 'contacts', 'contact_identities', 'conversations',
    'messages', 'templates', 'wa_templates', 'kb_documents', 'kb_chunks', 'ai_settings',
    'ai_runs', 'handoffs', 'webhook_events', 'usage_counters', 'audit_log'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant()) '
      'WITH CHECK (tenant_id = app_current_tenant())', t);
  END LOOP;
END
$$;
-- webhook_events.tenant_id is NULL until the channel is resolved; the week 2 webhook receiver
-- gets its own role and policy for that. Until then javob_app cannot see unresolved events.

-- Login happens before the tenant is known. This function (owned by the migration role, so it
-- bypasses RLS) returns only what login needs for one email, across companies.
CREATE FUNCTION auth_login_candidates(p_email text)
  RETURNS TABLE (
    user_id uuid,
    tenant_id uuid,
    tenant_slug text,
    tenant_name text,
    tenant_status "TenantStatus",
    password_hash text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.tenant_id, t.slug, t.name, t.status, u.password_hash
  FROM users u
  JOIN tenants t ON t.id = u.tenant_id
  WHERE u.email = lower(btrim(p_email))
    AND t.status <> 'deleted'
  ORDER BY t.created_at
  LIMIT 20
$$;
REVOKE ALL ON FUNCTION auth_login_candidates(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_login_candidates(text) TO javob_app;
