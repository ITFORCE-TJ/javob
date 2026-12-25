import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

export interface MetaCall {
  method: string;
  path: string;
  query: Record<string, string>;
  token: string | null;
  body: Record<string, unknown>;
  at: number;
}

type Reply = { status: number; body: unknown };

/**
 * A fake Graph API (graph.facebook.com, graph.instagram.com and api.instagram.com on one port):
 * records every call and answers like Meta for the calls Javob makes. `once` queues a one-off
 * reply for a path (e.g. a rate-limit error).
 */
export class MetaMock {
  readonly calls: MetaCall[] = [];
  private server?: Server;
  private readonly onceQueue: { match: RegExp; reply: Reply }[] = [];
  private next = 1;
  /** Message templates returned by GET /<waba>/message_templates. */
  templates: unknown[] = [];
  /** Pages returned by GET /me/accounts. */
  pages: { id: string; name: string; access_token: string; tasks?: string[] }[] = [];

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')));
      req.on('end', () => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const auth = req.headers.authorization;
        let body: Record<string, unknown> = {};
        if (raw) {
          body = (req.headers['content-type'] ?? '').includes('application/x-www-form-urlencoded')
            ? Object.fromEntries(new URLSearchParams(raw))
            : (JSON.parse(raw) as Record<string, unknown>);
        }
        const call: MetaCall = {
          method: req.method ?? 'GET',
          path: url.pathname,
          query: Object.fromEntries(url.searchParams),
          token: auth?.startsWith('Bearer ')
            ? auth.slice(7)
            : (url.searchParams.get('access_token') ?? null),
          body,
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

  once(match: RegExp, status: number, body: unknown): void {
    this.onceQueue.push({ match, reply: { status, body } });
  }

  callsTo(method: string, path: RegExp): MetaCall[] {
    return this.calls.filter((c) => c.method === method && path.test(c.path));
  }

  private error(status: number, code: number, message: string, subcode?: number): Reply {
    return {
      status,
      body: { error: { message, type: 'OAuthException', code, error_subcode: subcode } },
    };
  }

  private reply(call: MetaCall): Reply {
    const queued = this.onceQueue.findIndex((q) => q.match.test(`${call.method} ${call.path}`));
    if (queued >= 0) return this.onceQueue.splice(queued, 1)[0]!.reply;
    const p = call.path;
    const ok = { status: 200, body: { success: true } };

    // --- Facebook OAuth (WhatsApp Embedded Signup code, Facebook Login code, long-lived exchange)
    if (call.method === 'GET' && /^\/v[\d.]+\/oauth\/access_token$/.test(p)) {
      if (call.query.grant_type === 'fb_exchange_token')
        return {
          status: 200,
          body: { access_token: `long-${call.query.fb_exchange_token}`, token_type: 'bearer' },
        };
      if (call.query.code?.startsWith('good-'))
        return {
          status: 200,
          body: { access_token: `token-for-${call.query.code}`, token_type: 'bearer' },
        };
      return this.error(400, 100, 'Invalid verification code format.', 36007);
    }
    // --- Instagram OAuth (api.instagram.com, unversioned) and token exchange / refresh
    if (call.method === 'POST' && p === '/oauth/access_token') {
      if (call.body.code === 'ig-good-code')
        return {
          status: 200,
          body: { access_token: 'ig-short-token', user_id: '17841400000000001', permissions: [] },
        };
      return {
        status: 400,
        body: { error_type: 'OAuthException', code: 400, error_message: 'Invalid code' },
      };
    }
    if (
      call.method === 'GET' &&
      p === '/access_token' &&
      call.query.grant_type === 'ig_exchange_token'
    )
      return {
        status: 200,
        body: { access_token: 'ig-long-token', token_type: 'bearer', expires_in: 5_183_944 },
      };
    if (call.method === 'GET' && p === '/refresh_access_token')
      return {
        status: 200,
        body: {
          access_token: `${call.query.access_token}-refreshed`,
          token_type: 'bearer',
          expires_in: 5_183_944,
        },
      };

    const versioned = /^\/v[\d.]+\/(.+)$/.exec(p);
    if (!versioned) return this.error(404, 803, 'Unknown path');
    const rest = versioned[1]!;

    if (call.method === 'GET' && rest === 'me' && call.token === 'ig-long-token')
      return {
        status: 200,
        body: { user_id: '17841400000000001', id: '9000000001', username: 'bahor_mebel' },
      };
    if (call.method === 'GET' && rest === 'me/accounts')
      return { status: 200, body: { data: this.pages } };
    if (/^\d+\/subscribed_apps$|^me\/subscribed_apps$/.test(rest)) return ok;
    if (call.method === 'POST' && /^\d+\/register$/.test(rest)) return ok;
    if (call.method === 'GET' && /^\d+\/message_templates$/.test(rest))
      return {
        status: 200,
        body: { data: this.templates, paging: { cursors: { before: 'a', after: 'b' } } },
      };
    if (call.method === 'POST' && /^\d+\/messages$/.test(rest)) {
      const id = this.next++;
      return {
        status: 200,
        body: {
          messaging_product: 'whatsapp',
          messages: [{ id: `wamid.mock${id}` }],
          recipient_id: '1',
          message_id: `mid.mock${id}`,
        },
      };
    }
    if (call.method === 'GET' && /^\d+$/.test(rest))
      return {
        status: 200,
        body: { id: rest, display_phone_number: '+992 90 000 0001', verified_name: 'Бахор Мебель' },
      };
    return this.error(400, 100, `Unsupported request: ${call.method} ${rest}`);
  }
}
