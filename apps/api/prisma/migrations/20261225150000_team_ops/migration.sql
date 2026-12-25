-- Week 5: team work and operations.
-- 1. Assignment: tenants.assignment_mode (manual queue or round robin) and max open conversations per
--    operator; users.is_available (takes part in round robin) and last_assigned_at (round robin order).
-- 2. conversation_notes: internal notes on a conversation, staff only (RLS like every tenant table).
-- 3. Handoff reason "budget" (the company's daily AI spending limit is used up).
-- 4. Indexes for analytics by period and for the send-failure alert.
-- 5. ops_stats(): numbers across companies for /metrics and alerts (counts only, no tenant data).

-- CreateEnum
CREATE TYPE "AssignmentMode" AS ENUM ('manual', 'round_robin');

-- AlterEnum
ALTER TYPE "HandoffReason" ADD VALUE 'budget';

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "assignment_mode" "AssignmentMode" NOT NULL DEFAULT 'manual',
ADD COLUMN     "max_open_per_operator" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "is_available" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "last_assigned_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "conversation_notes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "author_id" UUID,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversation_notes_tenant_id_conversation_id_created_at_idx" ON "conversation_notes"("tenant_id", "conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "conversations_tenant_id_created_at_idx" ON "conversations"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "conversations_tenant_id_assignee_id_idx" ON "conversations"("tenant_id", "assignee_id");

-- CreateIndex
CREATE INDEX "handoffs_tenant_id_created_at_idx" ON "handoffs"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_tenant_id_created_at_idx" ON "messages"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_created_at_idx" ON "messages"("created_at");

-- AddForeignKey
ALTER TABLE "conversation_notes" ADD CONSTRAINT "conversation_notes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_notes" ADD CONSTRAINT "conversation_notes_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_notes" ADD CONSTRAINT "conversation_notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- ---------- Hand-written ----------

ALTER TABLE "conversation_notes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "conversation_notes"
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Monitoring (no tenant known): aggregate counts for the last p_since window. Returns numbers only.
CREATE FUNCTION ops_stats(p_since timestamptz)
  RETURNS TABLE (
    outbound_sent bigint,
    outbound_failed bigint,
    outbound_pending_old bigint,
    webhook_pending bigint,
    channels_active bigint,
    channels_error bigint
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT
    (SELECT count(*) FROM messages m
      WHERE m.created_at >= p_since AND m.direction = 'out' AND NOT m.is_draft
        AND m.delivery_status IN ('sent', 'delivered', 'read')),
    (SELECT count(*) FROM messages m
      WHERE m.created_at >= p_since AND m.direction = 'out' AND NOT m.is_draft
        AND m.delivery_status = 'failed'),
    -- Outgoing messages still pending after 5 minutes: the outbound worker is stuck or down.
    (SELECT count(*) FROM messages m
      WHERE m.created_at >= p_since AND m.created_at < now() - interval '5 minutes'
        AND m.direction = 'out' AND NOT m.is_draft AND m.delivery_status = 'pending'),
    (SELECT count(*) FROM webhook_events w WHERE w.processed_at IS NULL),
    (SELECT count(*) FROM channels c WHERE c.status = 'active'),
    (SELECT count(*) FROM channels c WHERE c.status = 'error')
$$;

REVOKE ALL ON FUNCTION ops_stats(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_stats(timestamptz) TO javob_app;

-- Round robin sweep (maintenance, no tenant known): open conversations with an operator but nobody
-- assigned, in companies that assign in turn. Returns ids only, oldest activity first.
CREATE FUNCTION round_robin_queue(p_limit integer)
  RETURNS TABLE (tenant_id uuid, conversation_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT c.tenant_id, c.id
  FROM conversations c
  JOIN tenants t ON t.id = c.tenant_id
  WHERE t.assignment_mode = 'round_robin'
    AND t.status = 'active'
    AND c.mode = 'human'
    AND c.assignee_id IS NULL
    AND c.status <> 'closed'
  ORDER BY c.last_message_at NULLS LAST
  LIMIT p_limit
$$;

REVOKE ALL ON FUNCTION round_robin_queue(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION round_robin_queue(integer) TO javob_app;
