// Loading a model from a URL: link normalization, fetching, and format sniffing.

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
  const url = new URL(input.trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http(s) links are supported');
  }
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

  let res: Response;
  try {
    res = await fetchImpl(url, { signal });
  } catch {
    // fetch() rejects with an opaque TypeError for both network failures and
    // CORS refusals; the browser deliberately doesn't say which.
    throw new Error(
      `Couldn't fetch the model. Either the server is unreachable, or it doesn't allow ` +
      `the viewer to fetch files from it (CORS). Download the file and drop it here instead.`,
    );
  }
  if (!res.ok) throw new Error(`Server returned HTTP ${res.status} ${res.statusText}`.trim());

  const declared = Number(res.headers.get('content-length'));
  if (declared > MAX_MODEL_BYTES) {
    throw new Error(`Model is ${(declared / 1e6).toFixed(0)} MB, over the ${MAX_MODEL_BYTES / 1e6} MB limit`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_MODEL_BYTES) {
    throw new Error(`Model is over the ${MAX_MODEL_BYTES / 1e6} MB limit`);
  }
  if (isGitLfsPointer(buf)) {
    throw new Error(
      'This link points to a Git LFS placeholder, not the model itself. ' +
      'Use the file\'s "Download" link (media.githubusercontent.com) instead.',
    );
  }
  if (contentType.includes('text/html')) {
    throw new Error('This link returned a web page, not a model file. Use a direct link to the file.');
  }
  return { url, buf };
}
