import {
  type AiDecision,
  type ConversationMode,
  type HandoffReason,
  type KbDocumentStatus,
  type KbSourceType,
} from './enums.js';

/**
 * Embedding dimension of kb_chunks.embedding (vector(1024) in the database). The Voyage voyage-4
 * family returns 1024 numbers by default; changing it needs a migration and re-embedding.
 */
export const EMBEDDING_DIMENSION = 1024;

export const KB_SEARCH_LIMIT = 5;

/** Phrases that always hand the conversation to an operator, in Russian and Tajik. */
export const DEFAULT_HANDOFF_KEYWORDS = [
  'оператор',
  'живой человек',
  'менеджер',
  'жалоба',
  'позовите человека',
  'одам',
  'оператор лозим',
  'шикоят',
  'бо одам',
] as const;

/** Working hours in the tenant's time zone. Days are ISO weekdays: 1 = Monday ... 7 = Sunday. */
export interface WorkingHours {
  enabled: boolean;
  days: Partial<Record<'1' | '2' | '3' | '4' | '5' | '6' | '7', { from: string; to: string }>>;
}

/** GET/PUT /api/v1/ai/settings */
export interface AiSettingsItem {
  personaPrompt: string;
  /** Claude model id for this company; null = the platform default (AI_MODEL). */
  model: string | null;
  /** The model used when `model` is null. */
  defaultModel: string;
  confidenceThreshold: number;
  handoffKeywords: string[];
  workingHours: WorkingHours;
  replyDelaySec: number;
  defaultMode: ConversationMode;
  handoffMessageRu: string;
  handoffMessageTg: string;
  offHoursMessageRu: string;
  offHoursMessageTg: string;
  /** False when the server has no AI provider configured (AI_PROVIDER=off). */
  aiAvailable: boolean;
  /** False when no embeddings provider is configured (knowledge search off). */
  knowledgeAvailable: boolean;
}

/** /api/v1/templates: quick replies sent without the LLM when a keyword matches. */
export interface TemplateItem {
  id: string;
  title: string;
  triggerKeywords: string[];
  bodyRu: string | null;
  bodyTg: string | null;
  priority: number;
  isActive: boolean;
  updatedAt: string;
}

/** /api/v1/knowledge/documents */
export interface KbDocumentItem {
  id: string;
  title: string;
  sourceType: KbSourceType;
  /** URL for url documents, file name for files, null for text. */
  sourceRef: string | null;
  status: KbDocumentStatus;
  error: string | null;
  chunksCount: number;
  indexedAt: string | null;
  createdAt: string;
}

/** GET /api/v1/knowledge/search?q= (owner/admin check of what the AI will find). */
export interface KbSearchHit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  content: string;
  score: number;
}

export interface KbSearchResult {
  hits: KbSearchHit[];
  minScore: number;
}

/** GET /api/v1/ai/runs: recent AI decisions for debugging. */
export interface AiRunItem {
  id: string;
  conversationId: string;
  model: string;
  decision: AiDecision;
  source: string;
  confidence: number | null;
  handoffReason: HandoffReason | null;
  reason: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: string;
  latencyMs: number | null;
  createdAt: string;
}
