import { HttpStatus } from '@nestjs/common';
import { apiError } from '../common/errors';
import { cleanText } from './chunking';

/** Upload limit for knowledge files. */
export const MAX_KB_FILE_BYTES = 10 * 1024 * 1024;
/** A document longer than this is cut (a price list or FAQ is far shorter). */
export const MAX_KB_TEXT_CHARS = 400_000;

export type KbFileKind = 'pdf' | 'docx' | 'text' | 'html';

/** Decides the kind by extension and magic bytes, not by the client's MIME type alone. */
export function detectFileKind(fileName: string, data: Buffer): KbFileKind | null {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const head = data.subarray(0, 5).toString('latin1');
  if (head.startsWith('%PDF')) return 'pdf';
  if (ext === 'docx' && head.startsWith('PK')) return 'docx';
  if (['txt', 'md', 'csv', 'tsv'].includes(ext)) return 'text';
  if (['html', 'htm'].includes(ext)) return 'html';
  return null;
}

/** Plain text from HTML: drops scripts, styles and tags, keeps block breaks. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|head|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|table|ul|ol)>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
  return cleanText(text);
}

/** HTML <title>, if any. */
export function htmlTitle(html: string): string | null {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = m?.[1] ? htmlToText(m[1]).slice(0, 200) : '';
  return title || null;
}

/** Extracts the text of an uploaded file. Throws a 400 for files it cannot read. */
export async function extractFileText(fileName: string, data: Buffer): Promise<string> {
  const kind = detectFileKind(fileName, data);
  let text: string;
  try {
    switch (kind) {
      case 'pdf': {
        const { extractText, getDocumentProxy } = await import('unpdf');
        const pdf = await getDocumentProxy(new Uint8Array(data));
        const result = await extractText(pdf, { mergePages: true });
        text = result.text;
        break;
      }
      case 'docx': {
        const mammoth = await import('mammoth');
        text = (await mammoth.extractRawText({ buffer: data })).value;
        break;
      }
      case 'html':
        text = htmlToText(data.toString('utf8'));
        break;
      case 'text':
        text = data.toString('utf8');
        break;
      default:
        throw apiError(
          HttpStatus.BAD_REQUEST,
          'UNSUPPORTED_FILE',
          'Supported files: PDF, DOCX, TXT, MD, CSV, HTML',
        );
    }
  } catch (error) {
    if (error instanceof Error && 'getStatus' in error) throw error;
    throw apiError(HttpStatus.BAD_REQUEST, 'UNSUPPORTED_FILE', 'Could not read the file');
  }
  const clean = cleanText(text).slice(0, MAX_KB_TEXT_CHARS);
  if (!clean) {
    throw apiError(
      HttpStatus.BAD_REQUEST,
      'UNSUPPORTED_FILE',
      'The file has no text (a scanned PDF needs text recognition first)',
    );
  }
  return clean;
}
