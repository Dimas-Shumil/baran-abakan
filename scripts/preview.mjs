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
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.webm': 'video/webm' };
const server = http.createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    const allowedAsset = /^\/site\/(?:css|fonts|img|scripts|menu|video)\/[\w./-]+$/.test(pathname) && !pathname.split('/').includes('..') && !pathname.split('/').some(part => part.replace(/[ .]+$/g, '').toLowerCase() === 'admin') && pathname.split('/').every(part => !part.startsWith('.'));
    const relative = pages.get(pathname) ?? (allowedAsset ? pathname.slice(1) : null);
    if (!relative || !Object.hasOwn(mime, path.extname(relative))) { res.writeHead(404).end('Not found'); return; }
    const file = await readFile(path.join(root, relative));
    const type = mime[path.extname(relative)];
    const headers = {
      'Content-Type': type,
      'Content-Length': file.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    };
    let body = file, status = 200;
    if (type === 'video/webm') {
      headers['Accept-Ranges'] = 'bytes';
      if (req.headers.range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        let start = 0, end = file.length - 1;
        if (match && (match[1] || match[2])) {
          if (!match[1]) start = Math.max(0, file.length - Number(match[2]));
          else {
            start = Number(match[1]);
            if (match[2]) end = Math.min(end, Number(match[2]));
          }
        }
        if (!match || (!match[1] && !match[2]) ||
            !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
            start < 0 || start >= file.length || end < start) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + file.length }).end();
          return;
        }
        status = 206;
        body = file.subarray(start, end + 1);
        headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + file.length;
        headers['Content-Length'] = body.length;
      }
    }
    res.writeHead(status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('Not found');
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Local prototype: http://127.0.0.1:${port}/`));
