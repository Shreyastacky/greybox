// Two ways to call the API:
//   - Integrations send `Authorization: Bearer gb_...` (a studio key).
//   - The web app holds an HttpOnly, SameSite=Strict session cookie. It never sees a key.
// Cookie-authenticated writes also need the X-Greybox-CSRF header and a same-origin
// Origin, so another website cannot make the browser act on the user's behalf.
import { RequestError } from '../input.mjs';

export const SESSION_COOKIE = 'gb_session';
const SAFE = new Set(['GET', 'HEAD']);

export function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

export function sessionCookie(token, maxAge, secure) {
  return [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Strict',
    `Max-Age=${maxAge}`, ...(secure ? ['Secure'] : [])].join('; ');
}

export function clearedCookie(secure) {
  return sessionCookie('', 0, secure);
}

// Same-origin proof for browser writes. Custom headers cannot be sent cross-site
// without a CORS preflight, and this service never grants CORS.
export function requireSameOrigin(req) {
  if (req.headers['x-greybox-csrf'] !== '1') throw new RequestError(403, 'Missing request verification header.');
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { host = null; }
    if (host !== req.headers.host) throw new RequestError(403, 'Cross-origin request refused.');
  }
}

export function authenticate(req, db) {
  const bearer = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (bearer) {
    const tenant = db.authenticate(bearer);
    return tenant ? { tenant, via: 'key' } : null;
  }
  const token = readCookie(req, SESSION_COOKIE);
  const tenant = token ? db.sessionTenant(token) : null;
  if (!tenant) return null;
  if (!SAFE.has(req.method)) requireSameOrigin(req);
  return { tenant, via: 'session', token };
}
