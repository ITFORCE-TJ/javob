-- Week 2: webhook receiver and ingest worker before the tenant is known.
--
-- A webhook arrives with no JWT. The receiver must read one channel (to check the secret and learn
-- the tenant) and store the raw event; the ingest worker must read events whose tenant is not yet
-- known (Telegram Business updates before the connection exists). javob_app sees no tenant rows
-- outside withTenant(), so these few SECURITY DEFINER functions (owned by the migration role, which
-- bypasses RLS) do exactly that and nothing more. Same approach as auth_login_candidates(): no second
-- database role or connection pool is needed, and the app role still cannot list other tenants' data.
-- No table changes.

-- Channel by id (Telegram bot mode: the id is in the webhook URL). Returns only what the receiver
-- needs: never credentials.
CREATE FUNCTION webhook_channel_by_id(p_id uuid)
  RETURNS TABLE (
    id uuid,
    tenant_id uuid,
    type "ChannelType",
    mode "ChannelMode",
    status "ChannelStatus",
    webhook_secret_hash text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.tenant_id, c.type, c.mode, c.status, c.webhook_secret_hash
  FROM channels c
  WHERE c.id = p_id
$$;

-- Channel by the channel-side id (Telegram business_connection id, later WhatsApp phone_number_id,
-- Instagram account id, Facebook page id).
CREATE FUNCTION webhook_channel_by_external(p_type "ChannelType", p_external_id text)
  RETURNS TABLE (
    id uuid,
    tenant_id uuid,
    type "ChannelType",
    mode "ChannelMode",
    status "ChannelStatus",
    webhook_secret_hash text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.tenant_id, c.type, c.mode, c.status, c.webhook_secret_hash
  FROM channels c
  WHERE c.type = p_type AND c.external_id = p_external_id
$$;

-- Stores a raw webhook payload (p_id: UUID v7 from the app, like every other primary key). tenant_id and channel_id may be NULL (not resolved yet); when a
-- channel is given, its own tenant is used, so a caller cannot file an event under another tenant.
CREATE FUNCTION webhook_event_insert(
  p_id uuid,
  p_source "WebhookSource",
  p_channel_id uuid,
  p_payload jsonb
)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  IF p_channel_id IS NOT NULL THEN
    SELECT c.tenant_id INTO v_tenant FROM channels c WHERE c.id = p_channel_id;
    IF v_tenant IS NULL THEN
      RAISE EXCEPTION 'webhook_event_insert: unknown channel %', p_channel_id;
    END IF;
  END IF;
  INSERT INTO webhook_events (id, tenant_id, source, channel_id, payload)
  VALUES (p_id, v_tenant, p_source, p_channel_id, p_payload);
  RETURN p_id;
END
$$;

-- Ingest worker: reads one event and counts the attempt.
CREATE FUNCTION webhook_event_claim(p_id uuid)
  RETURNS TABLE (
    id uuid,
    source "WebhookSource",
    tenant_id uuid,
    channel_id uuid,
    payload jsonb,
    processed_at timestamptz,
    attempts integer
  )
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  UPDATE webhook_events e
  SET attempts = e.attempts + 1
  WHERE e.id = p_id
  RETURNING e.id, e.source, e.tenant_id, e.channel_id, e.payload, e.processed_at, e.attempts
$$;

-- Ingest worker: marks an event done (p_error NULL) or records the error of this attempt.
-- The resolved channel fills in tenant_id/channel_id; the tenant always comes from the channel.
CREATE FUNCTION webhook_event_finish(p_id uuid, p_channel_id uuid, p_error text)
  RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  IF p_channel_id IS NOT NULL THEN
    SELECT c.tenant_id INTO v_tenant FROM channels c WHERE c.id = p_channel_id;
  END IF;
  UPDATE webhook_events e
  SET processed_at = CASE WHEN p_error IS NULL THEN now() ELSE e.processed_at END,
      error = left(p_error, 1000),
      channel_id = COALESCE(e.channel_id, CASE WHEN v_tenant IS NULL THEN NULL ELSE p_channel_id END),
      tenant_id = COALESCE(e.tenant_id, v_tenant)
  WHERE e.id = p_id;
END
$$;

-- Maintenance: events that were stored but never processed (queue was down, job lost).
CREATE FUNCTION webhook_events_pending(p_older_than_sec integer, p_max_attempts integer, p_limit integer)
  RETURNS TABLE (id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT e.id
  FROM webhook_events e
  WHERE e.processed_at IS NULL
    AND e.attempts < p_max_attempts
    AND e.received_at < now() - make_interval(secs => p_older_than_sec)
  ORDER BY e.received_at
  LIMIT p_limit
$$;

-- Maintenance: raw payloads are kept 30 days.
CREATE FUNCTION webhook_events_purge(p_older_than_days integer)
  RETURNS bigint
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  WITH deleted AS (
    DELETE FROM webhook_events e
    WHERE e.received_at < now() - make_interval(days => p_older_than_days)
    RETURNING 1
  )
  SELECT count(*) FROM deleted
$$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'webhook_channel_by_id(uuid)',
    'webhook_channel_by_external("ChannelType", text)',
    'webhook_event_insert(uuid, "WebhookSource", uuid, jsonb)',
    'webhook_event_claim(uuid)',
    'webhook_event_finish(uuid, uuid, text)',
    'webhook_events_pending(integer, integer, integer)',
    'webhook_events_purge(integer)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO javob_app', f);
  END LOOP;
END
$$;
