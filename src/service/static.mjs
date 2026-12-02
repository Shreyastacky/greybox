// Serves the web app from web/. Only known file types inside the web root are
// readable; any other non-API path falls back to index.html for client routing.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join, normalize, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

export const HTML_CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data:", "connect-src 'self'",
  "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
].join('; ');

export function createStatic(webRoot) {
  const root = normalize(webRoot + sep);
  async function load(path) {
    const ext = extname(path);
    const file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root)) return null;
    if (ext && !TYPES[ext]) return null;
    try { return { bytes: await readFile(ext ? file : join(root, 'index.html')), type: TYPES[ext || '.html'] }; }
    catch (err) { if (err.code === 'ENOENT' || err.code === 'EISDIR') return null; throw err; }
  }
  return async function serve(req, res, path) {
    let asset = await load(path);
    if (!asset && !extname(path)) asset = await load('/');
    if (!asset) return false;
    const etag = '"' + createHash('sha1').update(asset.bytes).digest('base64url') + '"';
    const headers = { 'content-type': asset.type, 'cache-control': 'no-cache', etag };
    if (asset.type.startsWith('text/html')) headers['content-security-policy'] = HTML_CSP;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return true; }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : asset.bytes);
    return true;
  };
}
