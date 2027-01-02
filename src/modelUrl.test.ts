import { describe, expect, it } from 'vitest';
import { fetchModelBytes, fileNameFromUrl, isGitLfsPointer, normalizeModelUrl, parseModelBytes, sniffFormat } from './modelUrl.ts';

const bytes = (s: string | number[]) =>
  (typeof s === 'string' ? new TextEncoder().encode(s) : new Uint8Array(s)).buffer as ArrayBuffer;

describe('normalizeModelUrl', () => {
  it('rewrites GitHub blob and raw page links to raw.githubusercontent.com', () => {
    expect(normalizeModelUrl('https://github.com/o/r/blob/main/models/m.omle'))
      .toBe('https://raw.githubusercontent.com/o/r/main/models/m.omle');
    expect(normalizeModelUrl('https://github.com/o/r/raw/v1.0/m.json'))
      .toBe('https://raw.githubusercontent.com/o/r/v1.0/m.json');
  });
  it('leaves other URLs alone', () => {
    const u = 'https://huggingface.co/o/r/resolve/main/m.omle?download=true';
    expect(normalizeModelUrl(u)).toBe(u);
    expect(normalizeModelUrl('  https://example.com/m.omle ')).toBe('https://example.com/m.omle');
  });
  it('rejects non-http links and garbage', () => {
    expect(() => normalizeModelUrl('file:///etc/passwd')).toThrow(/http/);
    expect(() => normalizeModelUrl('javascript:alert(1)')).toThrow(/http/);
    for (const input of ['', 'not a url', 'https://']) {
      expect(() => normalizeModelUrl(input)).toThrow(/Invalid model URL/);
    }
  });
});

describe('fileNameFromUrl', () => {
  it('uses the last path segment', () => {
    expect(fileNameFromUrl('https://x.com/a/my%20model.omle?x=1')).toBe('my model.omle');
    expect(fileNameFromUrl('https://x.com/')).toBe('model');
  });
});

describe('sniffFormat', () => {
  it('detects JSON, including leading whitespace and a BOM', () => {
    expect(sniffFormat(bytes('{"nodes":[]}'))).toBe('json');
    expect(sniffFormat(bytes('\n  {'))).toBe('json');
    expect(sniffFormat(bytes([0xef, 0xbb, 0xbf, 0x7b]))).toBe('json');
  });
  it('treats anything else as protobuf', () => {
    expect(sniffFormat(bytes([0x0a, 0x05, 0x7b]))).toBe('proto');
    expect(sniffFormat(bytes([]))).toBe('proto');
  });
  it('distinguishes a 123-byte metadata field from a JSON object', () => {
    expect(sniffFormat(bytes([0x0a, 0x7b, 0x0a, 0x05, 0x30, 0x2e, 0x36]))).toBe('proto');
    expect(sniffFormat(bytes('\n{\n  "nodes": []}'))).toBe('json');
    expect(sniffFormat(bytes('\n{\n}'))).toBe('json');
  });
});

describe('parseModelBytes', () => {
  it('rejects empty, unrelated, and unreadable files even if the decoder accepts them', () => {
    expect(() => parseModelBytes(bytes([]))).toThrow(/empty/);
    for (const input of ['{}', '{"message":"Not Found"}', '{"nodes":[]}', '{"truncated":', [0x78, 1], [0xff]]) {
      expect(() => parseModelBytes(bytes(input))).toThrow(/OMLE model/);
    }
  });

  it('accepts JSON and protobuf and preserves validation findings for the Inspector', () => {
    const metadata = { format_version: '0.7.0' };
    const binary = [10, 7, 10, 5, ...new TextEncoder().encode(metadata.format_version)];
    expect(parseModelBytes(bytes(binary)).model.metadata).toEqual(metadata);
    const json = JSON.stringify({ metadata, inputs: [{ name: 'x' }, { name: 'x' }] });
    expect(parseModelBytes(bytes(json)).validation.valid).toBe(false);
  });
});

describe('isGitLfsPointer', () => {
  it('recognizes an LFS pointer file', () => {
    expect(isGitLfsPointer(bytes('version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 12\n'))).toBe(true);
    expect(isGitLfsPointer(bytes('{"nodes":[]}'))).toBe(false);
  });
});

describe('fetchModelBytes', () => {
  const respond = (body: string, init: ResponseInit = {}) =>
    (async () => new Response(body, init)) as unknown as typeof fetch;

  it('returns bytes from the normalized URL', async () => {
    let requested = '';
    const f = (async (u: string) => { requested = u; return new Response('{}'); }) as unknown as typeof fetch;
    const { url, buf } = await fetchModelBytes('https://github.com/o/r/blob/main/m.json', f);
    expect(requested).toBe('https://raw.githubusercontent.com/o/r/main/m.json');
    expect(url).toBe(requested);
    expect(buf.byteLength).toBe(2);
  });
  it('explains network/CORS failures', async () => {
    const f = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    await expect(fetchModelBytes('https://x.com/m.omle', f)).rejects.toThrow(/CORS/);
  });
  it('reports HTTP errors', async () => {
    await expect(fetchModelBytes('https://x.com/m.omle', respond('', { status: 404, statusText: 'Not Found' })))
      .rejects.toThrow(/404/);
  });
  it('explains connection failures while reading the response body', async () => {
    const f = async () => new Response(new ReadableStream({
      start(controller) { controller.error(new TypeError('network error')); },
    }));
    await expect(fetchModelBytes('https://x.com/m.omle', f)).rejects.toThrow(/network connection/);
  });
  it('rejects HTML pages and LFS pointers', async () => {
    await expect(fetchModelBytes('https://x.com/m', respond('<html>', { headers: { 'content-type': 'text/html' } })))
      .rejects.toThrow(/web page/);
    await expect(fetchModelBytes('https://x.com/m', respond('version https://git-lfs.github.com/spec/v1\n')))
      .rejects.toThrow(/LFS/);
  });
});
