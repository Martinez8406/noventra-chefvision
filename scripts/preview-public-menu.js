import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import handler from '../api/public-menu.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function securityHeaders(res) {
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  for (const header of vercel.headers[0].headers) {
    res.setHeader(header.key, header.value);
  }
}

function sendFile(res, file) {
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
  if (url.pathname === '/sitemap.xml') {
    req.url = '/api/public-menu?op=sitemap';
    return handler(req, res);
  }
  if (url.pathname.startsWith('/menu/')) return handler(req, res);
  const rel = decodeURIComponent(url.pathname);
  if (rel.includes('..')) {
    res.statusCode = 400;
    res.end('bad path');
    return;
  }
  const candidates = [
    path.join(dist, rel === '/' ? 'index.html' : rel),
    path.join(root, 'public', rel),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return sendFile(res, file);
  }
  res.statusCode = 404;
  res.end('not found');
});

server.listen(port, '127.0.0.1', () => {
  console.log(`public menu preview http://127.0.0.1:${port}/menu/`);
});
