/**
 * Outbound JSON calls for "API call" nodes. HTTPS only, SSRF-guarded via
 * utils/safeFetch.assertPublicUrl (private/loopback/metadata addresses are
 * refused), no redirects, hard timeout and a capped response body.
 */
import { assertPublicUrl, UnsafeUrlError } from '../../utils/safeFetch.util.js';
import type { ApiRequest } from './engine/engine.js';

const MAX_BYTES = 256 * 1024;

export const fetchJson = async (req: ApiRequest): Promise<unknown> => {
  const url = await assertPublicUrl(req.url);
  if (url.protocol !== 'https:') throw new UnsafeUrlError('Only https URLs are allowed');
  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'PlatformChatbot/2', ...req.headers };
  if (req.body !== undefined) headers['content-type'] ??= 'application/json';
  const res = await fetch(url, {
    method: req.method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(Math.min(8000, Math.max(500, req.timeoutMs))),
    ...(req.body !== undefined ? { body: req.body } : {}),
  });
  if (res.status >= 300) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${res.status}`);
  }
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new Error('Response too large');
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : null;
};
