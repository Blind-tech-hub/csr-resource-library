// Node adapter: serves the static pages from public/ and passes everything else
// to the same handler that runs on Cloudflare Pages Functions.
//   PORT               port to listen on (default 3000)
//   DATA_DIR           where files are stored (default ./data)
//   STORE_LIMIT_BYTES  store ceiling in bytes (default 10 GiB)
import http from 'node:http';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createApp } from './api/app.js';
import { fsStore } from './api/store-fs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, 'public');
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, 'data'));
const LIMIT_BYTES = Number(process.env.STORE_LIMIT_BYTES || 10 * 1024 * 1024 * 1024);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const handle = createApp({ store: fsStore(DATA_DIR), limitBytes: LIMIT_BYTES });

function isAppPath(pathname) {
  return pathname === '/'
    || pathname.startsWith('/api/')
    || pathname.startsWith('/item/')
    || pathname.startsWith('/file/');
}

async function serveStatic(pathname, res) {
  const rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  let target = path.join(PUBLIC_DIR, rel);
  if (!target.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not allowed.\n');
    return;
  }
  let info = await stat(target).catch(() => null);
  if (info && info.isDirectory()) {
    target = path.join(target, 'index.html');
    info = await stat(target).catch(() => null);
  }
  if (!info || !info.isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found.\n');
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[path.extname(target)] || 'application/octet-stream',
    'content-length': String(info.size),
    'cache-control': 'no-cache',
  });
  createReadStream(target).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || `localhost:${PORT}`}`);
    if (req.method === 'GET' && !isAppPath(url.pathname)) {
      await serveStatic(url.pathname, res);
      return;
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
      else if (value != null) headers.set(key, value);
    }
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req);
    const request = new Request(url, { method: req.method, headers, body, duplex: 'half' });
    const response = await handle(request);
    const out = {};
    response.headers.forEach((value, key) => { out[key] = value; });
    res.writeHead(response.status, out);
    if (!response.body) {
      res.end();
      return;
    }
    Readable.fromWeb(response.body).pipe(res);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Something broke on the server: ${err && err.message ? err.message : err}\n`);
  }
});

server.listen(PORT, () => {
  console.log(`Library:  http://localhost:${PORT}/`);
  console.log(`Uploader: http://localhost:${PORT}/admin/`);
  console.log(`Data:     ${DATA_DIR}`);
  console.log(`Limit:    ${LIMIT_BYTES} bytes`);
});
