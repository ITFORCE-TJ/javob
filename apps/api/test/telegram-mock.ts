import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

export interface MockCall {
  token: string;
  method: string;
  body: Record<string, unknown>;
  at: number;
}

type Reply = { status: number; body: unknown };
type Handler = (call: MockCall) => Reply | undefined;

/**
 * A fake Telegram Bot API on localhost: records every call and answers like Telegram does.
 * Tests can queue one-off replies (e.g. a 429) with `once`.
 */
export class TelegramMock {
  readonly calls: MockCall[] = [];
  private server?: Server;
  private readonly onceQueue: { method: string; reply: Reply }[] = [];
  private nextMessageId = 1000;
  handler?: Handler;

  /** Bots the mock knows: token -> getMe result. */
  readonly bots = new Map<string, { id: number; username: string }>();

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')));
      req.on('end', () => {
        const match = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '');
        const call: MockCall = {
          token: match?.[1] ?? '',
          method: match?.[2] ?? '',
          body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
          at: Date.now(),
        };
        this.calls.push(call);
        const reply = this.reply(call);
        res.writeHead(reply.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()) ?? resolve());
  }

  once(method: string, status: number, body: unknown): void {
    this.onceQueue.push({ method, reply: { status, body } });
  }

  callsTo(method: string): MockCall[] {
    return this.calls.filter((c) => c.method === method);
  }

  private reply(call: MockCall): Reply {
    const queued = this.onceQueue.findIndex((q) => q.method === call.method);
    if (queued >= 0) return this.onceQueue.splice(queued, 1)[0]!.reply;
    const custom = this.handler?.(call);
    if (custom) return custom;
    const bot = this.bots.get(call.token);
    if (!bot)
      return { status: 401, body: { ok: false, error_code: 401, description: 'Unauthorized' } };
    switch (call.method) {
      case 'getMe':
        return {
          status: 200,
          body: {
            ok: true,
            result: { id: bot.id, is_bot: true, first_name: 'Bot', username: bot.username },
          },
        };
      case 'setWebhook':
      case 'deleteWebhook':
        return { status: 200, body: { ok: true, result: true } };
      case 'sendMessage':
      case 'sendPhoto':
      case 'sendDocument':
        return {
          status: 200,
          body: {
            ok: true,
            result: { message_id: this.nextMessageId++, date: Math.floor(Date.now() / 1000) },
          },
        };
      default:
        return { status: 404, body: { ok: false, error_code: 404, description: 'Not Found' } };
    }
  }
}

/** Polls until `check` returns a truthy value (or throws after `timeoutMs`). */
export async function waitFor<T>(
  check: () => Promise<T | undefined | null | false>,
  timeoutMs = 10_000,
): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error('waitFor: timed out');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
