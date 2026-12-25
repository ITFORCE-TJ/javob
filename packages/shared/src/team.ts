import {
  type ChannelType,
  type ConversationMode,
  type ConversationStatus,
  type HandoffReason,
  type Language,
  type UserRole,
} from './enums.js';

// ---------- Plans ----------

/**
 * Plan ids stored in `tenants.plan`. The limits below are starting values: the owner sets the
 * final prices and limits (open question in the functional spec). Change them here only.
 */
export const PLAN_IDS = ['trial', 'start', 'business', 'pro', 'pilot'] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export interface PlanLimits {
  /** Users of the company (owner, admins and operators together). */
  users: number;
  /** Connected channels (not counting disconnected ones). */
  channels: number;
  /** Replies the AI sends (or drafts) per calendar month; at the limit the AI only drafts. */
  aiRepliesPerMonth: number;
}

export const PLANS: Record<PlanId, { name: string; limits: PlanLimits }> = {
  trial: { name: 'Пробный', limits: { users: 5, channels: 4, aiRepliesPerMonth: 300 } },
  start: { name: 'Старт', limits: { users: 3, channels: 2, aiRepliesPerMonth: 1_000 } },
  business: { name: 'Бизнес', limits: { users: 10, channels: 4, aiRepliesPerMonth: 5_000 } },
  pro: { name: 'Про', limits: { users: 30, channels: 10, aiRepliesPerMonth: 20_000 } },
  /** Free pilot companies (week 6): set by `pilot:onboard`, never chosen in the app. */
  pilot: { name: 'Пилот', limits: { users: 10, channels: 4, aiRepliesPerMonth: 5_000 } },
};

/** Unknown plan ids (typos, old values) fall back to the trial limits. */
export function planOf(plan: string | null | undefined): {
  id: PlanId;
  name: string;
  limits: PlanLimits;
} {
  const id = (PLAN_IDS as readonly string[]).includes(plan ?? '') ? (plan as PlanId) : 'trial';
  return { id, ...PLANS[id] };
}

/** Share of a limit from which the app warns the owner (spec: 80%). */
export const PLAN_WARN_SHARE = 0.8;

/** GET /api/v1/company/usage */
export interface PlanUsage {
  plan: PlanId;
  planName: string;
  limits: PlanLimits;
  /** YYYY-MM in the company's time zone. */
  period: string;
  usage: {
    users: number;
    channels: number;
    aiReplies: number;
    conversations: number;
    aiCostUsd: number;
  };
  /** AI replies reached the monthly limit: the AI drafts, an operator sends. */
  aiLimitReached: boolean;
  /** At least one counter is at 80% of its limit or more. */
  warnings: Array<'users' | 'channels' | 'aiReplies'>;
}

// ---------- Team and assignment ----------

/** manual = conversations wait in a shared queue; round_robin = given in turn to operators online. */
export const ASSIGNMENT_MODES = ['manual', 'round_robin'] as const;
export type AssignmentMode = (typeof ASSIGNMENT_MODES)[number];

/** GET/PATCH /api/v1/company/team-settings */
export interface TeamSettings {
  assignmentMode: AssignmentMode;
  /** Open conversations one operator gets at most from automatic assignment. */
  maxOpenPerOperator: number;
}

/** One row of GET /api/v1/users (week 5 adds load and availability). */
export interface TeamMemberLoad {
  userId: string;
  /** Open conversations assigned to the user. */
  openAssigned: number;
  /** Median seconds from a customer message to this user's reply, last 30 days (null = no replies). */
  medianReplySec: number | null;
}

/** Payload of `conversation.assigned`: someone (or round robin) gave a conversation to a user. */
export interface ConversationAssignedEvent {
  conversationId: string;
  assigneeId: string | null;
  /** null = automatic assignment. */
  byUserId: string | null;
  contactName: string | null;
  channelType: ChannelType;
}

/** Payload of `presence`: a user came online or went offline. */
export interface PresenceEvent {
  userId: string;
  isOnline: boolean;
}

// ---------- Contacts (customer card) ----------

export interface ContactIdentityItem {
  id: string;
  channel: { id: string; type: ChannelType; name: string };
  profileName: string | null;
  createdAt: string;
}

export interface ContactConversationItem {
  id: string;
  channel: { id: string; type: ChannelType; name: string };
  status: ConversationStatus;
  mode: ConversationMode;
  lastMessageAt: string | null;
  createdAt: string;
}

/** Another contact that is probably the same person (same phone or the same name). */
export interface ContactDuplicate {
  id: string;
  name: string | null;
  phone: string | null;
  reason: 'phone' | 'name';
  channelTypes: ChannelType[];
}

/** GET /api/v1/contacts/:id */
export interface ContactDetail {
  id: string;
  name: string | null;
  phone: string | null;
  language: Language | null;
  tags: string[];
  notes: string | null;
  createdAt: string;
  identities: ContactIdentityItem[];
  conversations: ContactConversationItem[];
  duplicates: ContactDuplicate[];
}

/** One row of GET /api/v1/contacts */
export interface ContactListItem {
  id: string;
  name: string | null;
  phone: string | null;
  tags: string[];
  channelTypes: ChannelType[];
  lastMessageAt: string | null;
  createdAt: string;
}

export interface ContactPage {
  items: ContactListItem[];
  nextCursor: string | null;
}

/** Tags are short labels; the API trims them and keeps at most this many per contact. */
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

// ---------- Internal notes ----------

/** A note on a conversation, visible only to the company's staff (never sent to the customer). */
export interface ConversationNoteItem {
  id: string;
  conversationId: string;
  authorId: string | null;
  authorName: string | null;
  text: string;
  createdAt: string;
}

// ---------- Analytics ----------

export const ANALYTICS_PERIODS = ['1', '7', '30', '90'] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

/** GET /api/v1/analytics/summary?days=7 */
export interface AnalyticsSummary {
  from: string;
  to: string;
  days: number;
  timezone: string;
  totals: {
    /** Conversations started in the period. */
    conversations: number;
    messagesIn: number;
    /**
     * Conversations the AI handled without a person: no handoff, no operator message, the AI
     * answered, and the customer has not written for 24 hours (or the conversation is closed).
     */
    aiResolved: number;
    /** Conversations old enough to judge (quiet for 24 hours or closed): the base for the share. */
    aiResolvedBase: number;
    /** aiResolved / aiResolvedBase, 0..1; null when the base is 0. */
    aiResolvedShare: number | null;
    handoffs: number;
    aiReplies: number;
    aiCostUsd: number;
  };
  firstResponse: {
    /** Seconds from the first customer message to the first answer (AI or operator). */
    medianSec: number | null;
    p90Sec: number | null;
    aiMedianSec: number | null;
    operatorMedianSec: number | null;
  };
  /** One row per day in the company's time zone, oldest first. */
  daily: Array<{ date: string; conversations: number; aiResolved: number; handoffs: number }>;
  byChannel: Array<{ type: ChannelType; conversations: number }>;
  handoffReasons: Array<{ reason: HandoffReason; count: number }>;
  operators: Array<{
    userId: string;
    name: string;
    role: UserRole;
    replies: number;
    conversations: number;
    medianFirstReplySec: number | null;
  }>;
  /** Latest customer questions the AI could not answer (no knowledge / low confidence), to add to the knowledge base. */
  unanswered: Array<{
    conversationId: string;
    text: string;
    reason: HandoffReason;
    createdAt: string;
  }>;
  /** True for operators: the numbers cover only their own conversations. */
  ownOnly: boolean;
}
