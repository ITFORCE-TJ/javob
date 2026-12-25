import { type UserRole } from './enums.js';

/** Password rules shared by the API (validation) and the web forms (hints). */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Company slug: lowercase latin letters, digits and dashes, 3-40 chars, no dash at the ends. */
export const TENANT_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthTenant {
  id: string;
  name: string;
  slug: string;
}

/** Returned by register, login and refresh. Expiry times are ISO 8601 UTC. */
export interface AuthSession {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  user: AuthUser;
  tenant: AuthTenant;
}

export interface MeResponse {
  user: AuthUser;
  tenant: AuthTenant;
}

/** One row of GET /api/v1/users. */
export interface TeamMember extends AuthUser {
  isOnline: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  /** Takes part in automatic assignment (an operator can pause it, e.g. on a break). */
  isAvailable: boolean;
  /** Open conversations assigned to the user. */
  openAssigned: number;
  /** Median seconds from a customer message to this user's reply, last 30 days (null = no replies). */
  medianReplySec: number | null;
}

/** `details` of a COMPANY_REQUIRED error: the email belongs to several companies. */
export interface CompanyChoice {
  slug: string;
  name: string;
}
