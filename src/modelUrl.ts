// Loading a model from a URL: link normalization, fetching, and format sniffing.
import { fromJSON, fromProtoBinary, validate } from '@openmle/omle';

/** Refuse anything larger, so a wrong link can't freeze the tab parsing it. */
export const MAX_MODEL_BYTES = 200 * 1024 * 1024;

/**
 * Turn a link people commonly copy into one that serves the raw file.
 *
 * A github.com "blob" link is the HTML page around the file, and github.com
 * doesn't allow cross-origin fetches anyway; raw.githubusercontent.com serves
 * the bytes with CORS enabled. Every other URL is returned unchanged.
 */
export function normalizeModelUrl(input: string): string {
  const value = input.trim();
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) {
    throw new Error('Invalid model URL. Use a complete http:// or https:// link to an OMLE file.');
  }
  const url = new URL(value);
  if (url.hostname === 'github.com' || url.hostname === 'www.github.com') {
    // /{owner}/{repo}/blob/{ref}/{path...}  or  /{owner}/{repo}/raw/{ref}/{path...}
    const m = url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  return url.toString();
}

/** Last path segment of the URL, for display as the file name. */
export function fileNameFromUrl(url: string): string {
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean).pop();
    return seg ? decodeURIComponent(seg) : 'model';
  } catch {
    return 'model';
  }
}

export type ModelFormat = 'json' | 'proto';

/**
 * Decide the format from the bytes rather than the extension, since URLs often
 * lack one (or carry a query string). A protobuf metadata field of length 123
 * starts with 0x0a 0x7b, which also looks like a newline and a JSON object.
 * Check for a quoted key or an empty object after the opening brace.
 */
export function sniffFormat(buf: ArrayBuffer): ModelFormat {
  const bytes = new Uint8Array(buf, 0, Math.min(buf.byteLength, 64));
  const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let opened = false;
  for (let i = hasBom ? 3 : 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) continue;
    if (opened) return b === 0x22 || b === 0x7d ? 'json' : 'proto';
    if (b !== 0x7b) return 'proto';
    opened = true;
  }
  return opened ? 'json' : 'proto';
}

export function parseModelBytes(buf: ArrayBuffer) {
  if (!buf.byteLength) throw new Error('The file is empty. Choose an OMLE model file.');
  try {
    const model = sniffFormat(buf) === 'json'
      ? fromJSON(new TextDecoder().decode(buf))
      : fromProtoBinary(buf);
    // Both decoders can accept unrelated data. Keep recognizable pipelines
    // inspectable even when they have issues for the Validation section.
    if (model.metadata?.format_version || model.nodes?.some(node => node.op || node.composite)) {
      return { model, validation: validate(model) };
    }
  } catch {
    // Avoid exposing raw protobuf offsets or fragments of an invalid response.
  }
  throw new Error('Could not read this file as an OMLE model. Choose a binary .omle file or an OMLE JSON document.');
}

/** A Git LFS pointer is a tiny text file standing in for the real model. */
export function isGitLfsPointer(buf: ArrayBuffer): boolean {
  if (buf.byteLength > 1024) return false;
  return new TextDecoder().decode(buf).startsWith('version https://git-lfs');
}

/** Fetch a model's bytes, turning the common failures into actionable messages. */
export async function fetchModelBytes(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ url: string; buf: ArrayBuffer }> {
  const url = normalizeModelUrl(rawUrl);

  // A connection can fail before headers arrive or partway through the body.
  const downloadFailed = (): never => {
    throw new Error('Could not download the model. Check your network connection and whether the server allows cross-origin requests (CORS).');
  };
  const res = await fetchImpl(url, { signal }).catch(downloadFailed);
  if (!res.ok) throw new Error(`Server returned HTTP ${res.status} ${res.statusText}`.trim());

  const declared = Number(res.headers.get('content-length'));
  if (declared > MAX_MODEL_BYTES) {
    throw new Error(`Model is ${(declared / 1e6).toFixed(0)} MB, over the ${MAX_MODEL_BYTES / 1e6} MB limit`);
  }
  if (res.headers.get('content-type')?.includes('text/html')) {
    throw new Error('This link returned a web page. Use a direct link to the OMLE file.');
  }
  const buf = await res.arrayBuffer().catch(downloadFailed);
  if (buf.byteLength > MAX_MODEL_BYTES) {
    throw new Error(`Model is over the ${MAX_MODEL_BYTES / 1e6} MB limit`);
  }
  if (isGitLfsPointer(buf)) {
    throw new Error(
      'This link points to a Git LFS placeholder, not the model itself. ' +
      'Use the file\'s "Download" link (media.githubusercontent.com) instead.',
    );
  }
  return { url, buf };
}
