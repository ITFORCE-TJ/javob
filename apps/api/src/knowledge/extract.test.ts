import { describe, expect, it } from 'vitest';
import { detectFileKind, extractFileText, htmlTitle, htmlToText } from './extract';
import { isPrivateAddress } from './fetch-url';

/** Smallest valid one-page PDF with a line of Latin text (built by hand, offsets computed). */
function tinyPdf(text: string): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

describe('file text extraction', () => {
  it('detects kinds by content and extension', () => {
    expect(detectFileKind('x.bin', Buffer.from('%PDF-1.7'))).toBe('pdf');
    expect(detectFileKind('прайс.docx', Buffer.from('PK\u0003\u0004'))).toBe('docx');
    expect(detectFileKind('faq.md', Buffer.from('# FAQ'))).toBe('text');
    expect(detectFileKind('photo.jpg', Buffer.from([0xff, 0xd8]))).toBeNull();
  });

  it('reads text and html files', async () => {
    expect(await extractFileText('faq.txt', Buffer.from('Вопрос?\r\nОтвет.'))).toBe(
      'Вопрос?\nОтвет.',
    );
    const html =
      '<html><head><title>Цены</title><style>p{}</style></head><body><p>Диван</p><script>x()</script><li>Стол</li></body></html>';
    expect(htmlToText(html)).toBe('Диван\n\n- Стол');
    expect(htmlTitle(html)).toBe('Цены');
  });

  it('reads a PDF', async () => {
    const text = await extractFileText('price.pdf', tinyPdf('Sofa Bahor costs 3200 somoni'));
    expect(text).toContain('Sofa Bahor costs 3200 somoni');
  });

  it('rejects unsupported and empty files', async () => {
    await expect(extractFileText('a.exe', Buffer.from('MZ'))).rejects.toThrow();
    await expect(extractFileText('a.txt', Buffer.from('   '))).rejects.toThrow();
  });
});

describe('isPrivateAddress', () => {
  it('blocks internal addresses', () => {
    for (const a of [
      '127.0.0.1',
      '10.1.2.3',
      '192.168.1.1',
      '172.20.0.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
      '::ffff:127.0.0.1',
    ]) {
      expect(isPrivateAddress(a)).toBe(true);
    }
    for (const a of ['8.8.8.8', '185.12.1.1', '2a00:1450::1'])
      expect(isPrivateAddress(a)).toBe(false);
  });
});
