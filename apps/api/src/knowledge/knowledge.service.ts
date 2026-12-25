import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type KbDocumentItem,
  KB_SEARCH_LIMIT,
  type KbSearchHit,
  type KbSearchResult,
} from '@javob/shared';
import { AiProviders } from '../ai/ai-providers.module';
import { toVectorLiteral } from '../ai/providers/embeddings';
import { type PromptChunk } from '../ai/prompt';
import { type AuthContext } from '../auth/auth-context';
import { writeAudit } from '../audit/audit';
import { apiError, notFound } from '../common/errors';
import { isUuid, uuidv7 } from '../common/uuid7';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queues/queues.module';
import { chunkText } from './chunking';
import { extractFileText, MAX_KB_FILE_BYTES } from './extract';
import { fetchPageText, UrlNotAllowedError, assertPublicUrl } from './fetch-url';
import { type CreateTextDocumentInput, type CreateUrlDocumentInput } from './knowledge.schemas';

type DocumentRow = Prisma.KbDocumentGetPayload<object>;

export function toDocumentItem(d: DocumentRow): KbDocumentItem {
  return {
    id: d.id,
    title: d.title,
    sourceType: d.sourceType,
    sourceRef: d.sourceType === 'file' ? (d.fileName ?? d.sourceRef) : d.sourceRef,
    status: d.status,
    error: d.error,
    chunksCount: d.chunksCount,
    indexedAt: d.indexedAt ? d.indexedAt.toISOString() : null,
    createdAt: d.createdAt.toISOString(),
  };
}

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

/** Knowledge base: documents (text, file, web page) cut into chunks with embeddings for search. */
@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly ai: AiProviders,
  ) {}

  async list(auth: AuthContext): Promise<KbDocumentItem[]> {
    const rows = await this.prisma.withTenant(auth.tenantId, (tx) =>
      tx.kbDocument.findMany({
        where: { tenantId: auth.tenantId },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    );
    return rows.map(toDocumentItem);
  }

  createText(auth: AuthContext, input: CreateTextDocumentInput): Promise<KbDocumentItem> {
    return this.create(auth, {
      title: input.title,
      sourceType: 'text',
      sourceRef: null,
      content: input.text,
    });
  }

  async createUrl(auth: AuthContext, input: CreateUrlDocumentInput): Promise<KbDocumentItem> {
    try {
      await assertPublicUrl(input.url);
    } catch (error) {
      if (error instanceof UrlNotAllowedError) {
        throw apiError(HttpStatus.BAD_REQUEST, 'URL_NOT_ALLOWED', error.message);
      }
      throw error;
    }
    return this.create(auth, {
      title: input.title || new URL(input.url).hostname,
      sourceType: 'url',
      sourceRef: input.url,
      content: null,
    });
  }

  async createFile(
    auth: AuthContext,
    file: UploadedFile | undefined,
    title?: string,
  ): Promise<KbDocumentItem> {
    if (!file) throw apiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Attach a file');
    if (file.size > MAX_KB_FILE_BYTES) {
      throw apiError(HttpStatus.BAD_REQUEST, 'UNSUPPORTED_FILE', 'The file is larger than 10 MB');
    }
    // Multer gives latin1 file names; browsers send UTF-8.
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);
    const content = await extractFileText(fileName, file.buffer);
    return this.create(auth, {
      title: title || fileName.replace(/\.[^.]+$/, '') || 'Документ',
      sourceType: 'file',
      sourceRef: null,
      fileName,
      content,
    });
  }

  async reindex(auth: AuthContext, id: string): Promise<KbDocumentItem> {
    const doc = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth.tenantId, id);
      return tx.kbDocument.update({
        where: { id: current.id },
        data: { status: 'processing', error: null },
      });
    });
    await this.queues.enqueueKbIndex(auth.tenantId, doc.id);
    return toDocumentItem(doc);
  }

  async remove(auth: AuthContext, id: string): Promise<void> {
    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const current = await this.find(tx, auth.tenantId, id);
      await tx.kbDocument.delete({ where: { id: current.id } }); // chunks cascade
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'knowledge.delete',
        entity: 'kb_document',
        entityId: current.id,
        data: { title: current.title },
      });
    });
  }

  /** What the AI would find for this text (owner/admin check on the knowledge screen). */
  async searchForUser(auth: AuthContext, q: string): Promise<KbSearchResult> {
    this.requireEmbeddings();
    const hits = await this.search(auth.tenantId, q, { withLowScores: true });
    return { hits, minScore: this.ai.minScore };
  }

  /** Chunks for the AI prompt: tenant's ready chunks of the current model above the minimum score. */
  async searchForPrompt(tenantId: string, text: string): Promise<PromptChunk[]> {
    const hits = await this.search(tenantId, text, { withLowScores: false });
    return hits.map((h) => ({ id: h.chunkId, content: h.content, documentTitle: h.documentTitle }));
  }

  private async search(
    tenantId: string,
    text: string,
    options: { withLowScores: boolean },
  ): Promise<KbSearchHit[]> {
    const embeddings = this.ai.embeddings;
    if (!embeddings) return [];
    const { vectors } = await embeddings.embed([text], 'query');
    const vector = toVectorLiteral(vectors[0] ?? []);
    const rows = await this.prisma.withTenant(
      tenantId,
      (tx) =>
        tx.$queryRaw<
          { id: string; document_id: string; title: string; content: string; score: number }[]
        >`
        SELECT c.id, c.document_id, d.title, c.content,
               1 - (c.embedding <=> ${vector}::vector) AS score
        FROM kb_chunks c
        JOIN kb_documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id
        WHERE c.tenant_id = ${tenantId}::uuid
          AND c.embedding_model = ${embeddings.model}
          AND d.status = 'ready'
        ORDER BY c.embedding <=> ${vector}::vector
        LIMIT ${KB_SEARCH_LIMIT}`,
    );
    return rows
      .map((r) => ({
        chunkId: r.id,
        documentId: r.document_id,
        documentTitle: r.title,
        content: r.content,
        score: Math.round(Number(r.score) * 1000) / 1000,
      }))
      .filter((h) => options.withLowScores || h.score >= this.ai.minScore);
  }

  /**
   * kb-index worker step: text (stored, or fetched again for a web page) -> chunks -> embeddings
   * -> kb_chunks, replacing the old chunks in one transaction. Errors are shown on the document.
   */
  async index(tenantId: string, documentId: string): Promise<'indexed' | 'missing' | 'failed'> {
    const doc = await this.prisma.withTenant(tenantId, (tx) =>
      tx.kbDocument.findFirst({ where: { id: documentId, tenantId } }),
    );
    if (!doc) return 'missing';
    try {
      const embeddings = this.ai.embeddings;
      if (!embeddings) throw new KbIndexError('Поиск по базе знаний не настроен на сервере');
      let text = doc.content ?? '';
      let title = doc.title;
      if (doc.sourceType === 'url' && doc.sourceRef) {
        try {
          const page = await fetchPageText(doc.sourceRef);
          text = page.text;
          if (page.title && title === new URL(doc.sourceRef).hostname) title = page.title;
        } catch (error) {
          throw new KbIndexError(
            error instanceof Error ? error.message : 'Страница не загрузилась',
          );
        }
      }
      const chunks = chunkText(text);
      if (chunks.length === 0) throw new KbIndexError('В документе нет текста');
      const { vectors } = await embeddings.embed(
        chunks.map((c) => `${title}\n${c.content}`),
        'document',
      );
      await this.prisma.withTenant(
        tenantId,
        async (tx) => {
          const still = await tx.kbDocument.count({ where: { id: doc.id, tenantId } });
          if (!still) return;
          await tx.$executeRaw`DELETE FROM kb_chunks WHERE tenant_id = ${tenantId}::uuid AND document_id = ${doc.id}::uuid`;
          for (const [i, chunk] of chunks.entries()) {
            const vector = toVectorLiteral(vectors[i] ?? []);
            await tx.$executeRaw`
              INSERT INTO kb_chunks (id, tenant_id, document_id, content, embedding, embedding_model, tokens)
              VALUES (${uuidv7()}::uuid, ${tenantId}::uuid, ${doc.id}::uuid, ${chunk.content},
                      ${vector}::vector, ${embeddings.model}, ${chunk.tokens})`;
          }
          await tx.kbDocument.update({
            where: { id: doc.id },
            data: {
              title,
              status: 'ready',
              error: null,
              chunksCount: chunks.length,
              indexedAt: new Date(),
            },
          });
        },
        { timeoutMs: 60_000 },
      );
      return 'indexed';
    } catch (error) {
      // A readable problem with the document itself: show it and stop. Anything else (the
      // embeddings API is down) is retried by the queue.
      if (!(error instanceof KbIndexError)) throw error;
      await this.markFailed(tenantId, doc.id, error.message);
      return 'failed';
    }
  }

  /** Called by the worker after the last retry of a job that kept failing. */
  async markFailed(tenantId: string, documentId: string, message: string): Promise<void> {
    await this.prisma
      .withTenant(tenantId, (tx) =>
        tx.kbDocument.updateMany({
          where: { id: documentId, tenantId },
          data: { status: 'error', error: message.slice(0, 500) },
        }),
      )
      .catch((e: unknown) => this.logger.warn(`markFailed ${documentId}: ${String(e)}`));
  }

  private async create(
    auth: AuthContext,
    data: {
      title: string;
      sourceType: 'text' | 'url' | 'file';
      sourceRef: string | null;
      content: string | null;
      fileName?: string;
    },
  ): Promise<KbDocumentItem> {
    this.requireEmbeddings();
    const doc = await this.prisma.withTenant(auth.tenantId, async (tx) => {
      const created = await tx.kbDocument.create({
        data: { tenantId: auth.tenantId, status: 'processing', ...data },
      });
      await writeAudit(tx, {
        tenantId: auth.tenantId,
        userId: auth.userId,
        action: 'knowledge.create',
        entity: 'kb_document',
        entityId: created.id,
        data: { title: created.title, sourceType: created.sourceType },
      });
      return created;
    });
    await this.queues.enqueueKbIndex(auth.tenantId, doc.id);
    return toDocumentItem(doc);
  }

  private requireEmbeddings(): void {
    if (!this.ai.embeddings) {
      throw apiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'NOT_CONFIGURED',
        'Knowledge search is not configured on the server (EMBEDDINGS_PROVIDER)',
      );
    }
  }

  private async find(tx: Prisma.TransactionClient, tenantId: string, id: string) {
    if (!isUuid(id)) throw notFound('Document not found');
    const doc = await tx.kbDocument.findFirst({ where: { id, tenantId } });
    if (!doc) throw notFound('Document not found');
    return doc;
  }
}

/** A problem with the document itself (shown to the user, not retried). */
export class KbIndexError extends Error {}
