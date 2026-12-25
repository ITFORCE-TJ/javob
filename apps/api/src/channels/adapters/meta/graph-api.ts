import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../../../config/config.module';
import { type Env } from '../../../config/env';

/** Graph API error (`{ error: { code, error_subcode, message } }`) or transport failure (status 0). */
export class MetaApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | undefined,
    readonly subcode: number | undefined,
    readonly description: string,
  ) {
    super(`Meta API ${status}${code !== undefined ? ` #${code}` : ''}: ${description}`);
    this.name = 'MetaApiError';
  }
}

/** graph.facebook.com (WhatsApp, Messenger, Facebook Login) or graph.instagram.com (Instagram Login). */
export type MetaHost = 'facebook' | 'instagram' | 'instagram-oauth';

export interface MetaRequest {
  method?: 'GET' | 'POST' | 'DELETE';
  /** Sent as `Authorization: Bearer`, never in the URL. */
  token?: string;
  query?: Record<string, string | number | undefined>;
  /** JSON body (POST). */
  body?: Record<string, unknown>;
  /** application/x-www-form-urlencoded body (OAuth code exchange). */
  form?: Record<string, string>;
  /** Path without the version: false for OAuth endpoints that have none (api.instagram.com). */
  versioned?: boolean;
}

/**
 * Minimal Graph API client shared by the Meta adapters and the connect flows. Never logs URLs,
 * bodies or tokens; errors carry only Meta's message and codes.
 */
@Injectable()
export class MetaGraphApi {
  private readonly hosts: Record<MetaHost, string>;
  readonly version: string;

  constructor(
    @Inject(ENV)
    env: Pick<
      Env,
      'META_GRAPH_URL' | 'INSTAGRAM_GRAPH_URL' | 'INSTAGRAM_API_URL' | 'META_GRAPH_VERSION'
    >,
  ) {
    const trim = (url: string) => url.replace(/\/+$/, '');
    this.hosts = {
      facebook: trim(env.META_GRAPH_URL),
      instagram: trim(env.INSTAGRAM_GRAPH_URL),
      'instagram-oauth': trim(env.INSTAGRAM_API_URL),
    };
    this.version = env.META_GRAPH_VERSION;
  }

  async request<T>(host: MetaHost, path: string, req: MetaRequest = {}): Promise<T> {
    const versioned = req.versioned ?? host !== 'instagram-oauth';
    const url = new URL(
      `${this.hosts[host]}${versioned ? `/${this.version}` : ''}/${path.replace(/^\/+/, '')}`,
    );
    for (const [key, value] of Object.entries(req.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const headers: Record<string, string> = {};
    if (req.token) headers.Authorization = `Bearer ${req.token}`;
    let body: string | undefined;
    if (req.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(req.form).toString();
    } else if (req.body) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(req.body);
    }

    let res: Response;
    try {
      res = await fetch(url, {
        method: req.method ?? (body ? 'POST' : 'GET'),
        headers,
        ...(body !== undefined ? { body } : {}),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new MetaApiError(
        0,
        undefined,
        undefined,
        error instanceof Error ? error.name : 'network error',
      );
    }
    const data = (await res.json().catch(() => null)) as
      | (T & {
          error?: {
            message?: string;
            code?: number;
            error_subcode?: number;
            error_user_msg?: string;
          };
          // api.instagram.com answers errors in this shape
          error_type?: string;
          error_message?: string;
          code?: number;
        })
      | null;
    if (!res.ok || !data || data.error) {
      const e = data?.error;
      throw new MetaApiError(
        res.status,
        e?.code ?? (typeof data?.code === 'number' ? data.code : undefined),
        e?.error_subcode,
        e?.message ?? data?.error_message ?? `HTTP ${res.status}`,
      );
    }
    return data as T;
  }
}
