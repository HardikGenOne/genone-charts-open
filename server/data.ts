// The one place that knows where the stock files are kept. The page asks for /data/v1/...; a Source answers.
import type {R2Bucket} from '@cloudflare/workers-types';
export interface Found { body: ReadableStream | Blob | null; etag: string; size: number }
export interface Source { get(key: string, known: string | null): Promise<Found | null> }

/** Cloudflare R2: the bucket's website/ folder holds the v1/ folder with the stock files (described in docs/data.md). The rest of the bucket
 *  belongs to the updater and the price API: the website never reads or writes outside its folder. */
export const r2 = (bucket: R2Bucket): Source => ({
  async get(key, known) {
    const o = await bucket.get(`website/${key}`, known ? {onlyIf: {etagDoesNotMatch: known.replace(/^W\/|"/g, '')}} : undefined);
    return o && {body: 'body' in o ? (o.body as unknown as ReadableStream) : null, etag: o.httpEtag, size: o.size};
  },
});

const Allowed = /^v1\/(?:(?:list|results|days)\.json|days\/\d{4}-\d\d-\d\d-[0-9a-f]{10}\.json|5min\/[A-Za-z0-9_-]+\.bin|financials\/[A-Za-z0-9_-]+\.json)$/;
export async function serveData(request: Request, source: Source): Promise<Response> {
  const url = new URL(request.url), key = url.pathname.replace(/^\/data\//, '');
  if (request.method !== 'GET') return new Response('Only GET', {status: 405});
  if (!Allowed.test(key)) return new Response('Not found', {status: 404});
  const known = request.headers.get('if-none-match'), found = await source.get(key, known);
  if (!found) return new Response('Not found', {status: 404});
  const headers = new Headers({
    etag: found.etag, 'x-content-type-options': 'nosniff', 'content-type': key.endsWith('.json') ? 'application/json' : 'application/octet-stream',
    // Candle files carry the data's version in their address, so a browser may keep them. "private" keeps them out of shared caches.
    'cache-control': url.searchParams.has('v') ? 'private, max-age=31536000, immutable' : 'private, no-cache',
  });
  if (!found.body || known === found.etag) return new Response(null, {status: 304, headers});
  return new Response(found.body as BodyInit, {headers});
}
