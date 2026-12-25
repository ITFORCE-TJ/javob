-- Week 4: WhatsApp, Instagram and Messenger.
--
-- 1. messages.template: a WhatsApp template message ({ name, language, params }); text keeps the
--    rendered body for the inbox.
-- 2. Two more SECURITY DEFINER functions for work that has no tenant yet (same approach as the
--    *_webhooks migration): the template review webhook (keyed by Meta's template id) and the daily
--    Instagram token refresh (finds channels across companies, returns only ids).

ALTER TABLE "messages" ADD COLUMN "template" JSONB;

-- Webhook message_template_status_update: Meta sends its template id; the row's tenant follows
-- from the row itself. Returns how many rows changed.
CREATE FUNCTION wa_template_set_status(p_meta_template_id text, p_status "WaTemplateStatus")
  RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  WITH updated AS (
    UPDATE wa_templates t
    SET status = p_status, updated_at = now()
    WHERE t.meta_template_id = p_meta_template_id
    RETURNING 1
  )
  SELECT count(*)::integer FROM updated
$$;

-- Maintenance: active Instagram channels whose token expires before p_expires_before and that were
-- connected before p_connected_before (Instagram refreshes only tokens older than 24 hours).
CREATE FUNCTION instagram_channels_expiring(
  p_expires_before timestamptz,
  p_connected_before timestamptz,
  p_limit integer
)
  RETURNS TABLE (id uuid, tenant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.tenant_id
  FROM channels c
  WHERE c.type = 'instagram'
    AND c.status <> 'disconnected'
    AND c.token_expires_at IS NOT NULL
    AND c.token_expires_at < p_expires_before
    AND c.connected_at < p_connected_before
  ORDER BY c.token_expires_at
  LIMIT p_limit
$$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'wa_template_set_status(text, "WaTemplateStatus")',
    'instagram_channels_expiring(timestamptz, timestamptz, integer)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO javob_app', f);
  END LOOP;
END
$$;
