import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { htmlTitle, htmlToText, MAX_KB_TEXT_CHARS } from './extract';
import { cleanText } from './chunking';

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

export class UrlNotAllowedError extends Error {}

/** Private, loopback, link-local and other non-public addresses (SSRF guard). */
export function isPrivateAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) {
    const [a = 0, b = 0] = address.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const x = address.toLowerCase();
    if (x.startsWith('::ffff:')) return isPrivateAddress(x.slice(7));
    return (
      x === '::' ||
      x === '::1' ||
      x.startsWith('fc') ||
      x.startsWith('fd') ||
      x.startsWith('fe8') ||
      x.startsWith('fe9') ||
      x.startsWith('fea') ||
      x.startsWith('feb') ||
      x.startsWith('ff')
    );
  }
  return true;
}

/** Only public http(s) addresses on standard ports; checked before every request and redirect. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlNotAllowedError('Неверный адрес');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UrlNotAllowedError('Разрешены только адреса http и https');
  }
  if (url.username || url.password)
    throw new UrlNotAllowedError('Адреса с логином не поддерживаются');
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new UrlNotAllowedError('Разрешены только стандартные порты 80 и 443');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new UrlNotAllowedError('Внутренние адреса не разрешены');
  }
  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new UrlNotAllowedError('Сайт не найден');
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UrlNotAllowedError('Внутренние адреса не разрешены');
  }
  return url;
}

export interface FetchedPage {
  url: string;
  title: string | null;
  text: string;
}

/** Downloads a public web page and returns its text (HTML or plain text only, up to 3 MB). */
export async function fetchPageText(raw: string): Promise<FetchedPage> {
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const url = await assertPublicUrl(current);
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'User-Agent': 'JavobBot/1.0 (+knowledge base import)',
        Accept: 'text/html,text/plain',
      },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error(`Сайт перенаправил без адреса (HTTP ${response.status})`);
      current = new URL(location, url).toString();
      continue;
    }
    if (!response.ok) throw new Error(`Сайт ответил ошибкой HTTP ${response.status}`);
    const type = response.headers.get('content-type') ?? '';
    if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
      throw new Error('Страница не HTML и не текст; загрузите файл');
    }
    const body = await readLimited(response, MAX_BYTES);
    const isHtml = !/text\/plain/i.test(type);
    const text = (isHtml ? htmlToText(body) : cleanText(body)).slice(0, MAX_KB_TEXT_CHARS);
    if (!text) throw new Error('На странице нет текста');
    return { url: url.toString(), title: isHtml ? htmlTitle(body) : null, text };
  }
  throw new Error('Слишком много перенаправлений');
}

async function readLimited(response: Response, max: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error('Страница больше 3 МБ');
    }
    parts.push(value);
  }
  return Buffer.concat(parts).toString('utf8');
}
