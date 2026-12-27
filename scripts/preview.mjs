import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 4173);
const pages = new Map([
  ['/', 'public/index.html'],
  ['/en/', 'public/en/index.html'],
  ['/en', 'public/en/index.html'],
  ['/events', 'public/events.html'],
  ['/en/events', 'public/en/events.html'],
  ['/promotions', 'public/promotions.html'],
  ['/news', 'public/news.html'],
  ['/en/promotions', 'public/en/promotions.html'],
  ['/en/news', 'public/en/news.html'],
  ['/privacy', 'public/privacy.html'],
  ['/en/privacy', 'public/en/privacy.html'],
  ['/demo-data/events.json', 'demo-data/events.json']
]);
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };
const server = http.createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    const allowedAsset = /^\/site\/(?:css|fonts|img|scripts|menu)\/[\w./-]+$/.test(pathname) && !pathname.split('/').includes('..') && !pathname.split('/').some(part => part.replace(/[ .]+$/g, '').toLowerCase() === 'admin') && pathname.split('/').every(part => !part.startsWith('.'));
    const relative = pages.get(pathname) ?? (allowedAsset ? pathname.slice(1) : null);
    if (!relative || !Object.hasOwn(mime, path.extname(relative))) { res.writeHead(404).end('Not found'); return; }
    const file = await readFile(path.join(root, relative));
    res.writeHead(200, {
      'Content-Type': mime[path.extname(relative)],
      'Content-Length': file.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : file);
  } catch {
    res.writeHead(404).end('Not found');
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Local prototype: http://127.0.0.1:${port}/`));
