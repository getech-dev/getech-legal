import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const files = new Map([['/contact', ['contact.html', 'text/html; charset=utf-8']],['/', ['index.html', 'text/html; charset=utf-8']], ['/styles.css', ['styles.css', 'text/css; charset=utf-8']], ['/app.js', ['app.js', 'text/javascript; charset=utf-8']], ['/favicon.svg', ['favicon.svg', 'image/svg+xml']], ['/social.png', ['social.png', 'image/png']], ['/robots.txt', ['robots.txt', 'text/plain; charset=utf-8']], ['/sitemap.xml', ['sitemap.xml', 'application/xml']]]);
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
export const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://www.googletagmanager.com; style-src 'self'; img-src 'self' data: https://*.google-analytics.com; connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-cache'
};
const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...securityHeaders, Allow: 'GET, HEAD' }); res.end(); return;
  }
  let pathname;
  try { pathname = new URL(req.url, 'http://localhost').pathname; }
  catch { res.writeHead(400, securityHeaders); res.end('Invalid request.'); return; }
  if (pathname === '/book' || pathname === '/contact/' || pathname === '/book/') {
    res.writeHead(308, { ...securityHeaders, Location: pathname.startsWith('/book') ? '/contact#arrange-call' : '/contact' }); res.end(); return;
  }
  const match = files.get(pathname);
  try {
    const body = await readFile(path.join(root, match?.[0] || '404.html'));
    res.writeHead(match ? 200 : 404, { ...securityHeaders, 'Content-Type': match?.[1] || 'text/html; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(503, securityHeaders); res.end('Campaign build unavailable.');
  }
});
server.listen(port, host, () => console.log(`Contractors site listening on ${host}:${port}`));
