import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../../../config/config.module';
import { type Env } from '../../../config/env';

/** Error answer of the Bot API (`ok: false`) or a transport failure (status 0). */
export class TelegramApiError extends Error {
  constructor(
    readonly status: number,
    readonly description: string,
    readonly retryAfterSec?: number,
  ) {
    super(`Telegram API ${status}: ${description}`);
    this.name = 'TelegramApiError';
  }
}

export interface TelegramUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
}

/**
 * Minimal Bot API client. The token is part of the URL, so this class never logs URLs or bodies;
 * errors carry only Telegram's description.
 */
@Injectable()
export class TelegramApi {
  private readonly baseUrl: string;

  constructor(@Inject(ENV) env: Pick<Env, 'TELEGRAM_API_URL'>) {
    this.baseUrl = env.TELEGRAM_API_URL.replace(/\/+$/, '');
  }

  async call<T>(token: string, method: string, body: Record<string, unknown> = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new TelegramApiError(0, error instanceof Error ? error.name : 'network error');
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
      parameters?: { retry_after?: number };
    } | null;
    if (!res.ok || !data?.ok) {
      throw new TelegramApiError(
        data?.error_code ?? res.status,
        data?.description ?? `HTTP ${res.status}`,
        data?.parameters?.retry_after,
      );
    }
    return data.result as T;
  }

  getMe(token: string): Promise<TelegramUser> {
    return this.call<TelegramUser>(token, 'getMe');
  }
}
