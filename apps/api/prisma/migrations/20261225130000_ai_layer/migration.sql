-- Week 3: AI layer (knowledge base, templates, AI replies, handoff).

-- AlterEnum
ALTER TYPE "AiDecision" ADD VALUE 'failed';

-- AlterTable
ALTER TABLE "ai_runs" ADD COLUMN     "handoff_reason" "HandoffReason",
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'llm',
ADD COLUMN     "template_id" UUID;

-- AlterTable
ALTER TABLE "ai_settings" ADD COLUMN     "default_mode" "ConversationMode" NOT NULL DEFAULT 'ai_draft',
ADD COLUMN     "handoff_message_ru" TEXT NOT NULL DEFAULT 'Передаю ваш вопрос специалисту, он скоро ответит.',
ADD COLUMN     "handoff_message_tg" TEXT NOT NULL DEFAULT 'Саволи шуморо ба мутахассис мефиристам, ӯ ба зудӣ ҷавоб медиҳад.',
ADD COLUMN     "off_hours_message_ru" TEXT NOT NULL DEFAULT 'Сейчас нерабочее время. Специалист ответит вам в рабочие часы.',
ADD COLUMN     "off_hours_message_tg" TEXT NOT NULL DEFAULT 'Ҳоло вақти корӣ нест. Мутахассис дар соатҳои корӣ ба шумо ҷавоб медиҳад.';

-- AlterTable
ALTER TABLE "handoffs" ADD COLUMN     "details" TEXT;

-- AlterTable
ALTER TABLE "kb_documents" ADD COLUMN     "content" TEXT,
ADD COLUMN     "file_name" TEXT,
ADD COLUMN     "indexed_at" TIMESTAMPTZ(6);

-- ===== Hand-written parts Prisma cannot express =====

-- Embedding model chosen: Voyage voyage-4 family, 1024 dimensions (was a 1536 placeholder).
-- kb_chunks has never been written to before this migration, so nothing is lost; any rows would
-- have to be re-embedded anyway because the model changed.
DROP INDEX IF EXISTS "kb_chunks_embedding_hnsw_idx";
DELETE FROM "kb_chunks";
ALTER TABLE "kb_chunks" ALTER COLUMN "embedding" TYPE vector(1024) USING NULL;
CREATE INDEX "kb_chunks_embedding_hnsw_idx"
  ON "kb_chunks" USING hnsw ("embedding" vector_cosine_ops);
