// The whole API and the server-rendered public pages, in one Web-standard handler.
// Runs unchanged on Node (through server.js) and on Cloudflare Pages Functions.
import {
  renderLibrary, renderItem, renderMessage, formatSize, downloadPath,
} from './render.js';

const MAX = { title: 200, category: 60, description: 2000, filename: 255 };

function clean(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function json(status, data) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function html(status, body) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function newId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function newestFirst(a, b) {
  return String(b.uploadedAt).localeCompare(String(a.uploadedAt));
}

function matches(item, q, category) {
  if (category && String(item.category || '').toLowerCase() !== category.toLowerCase()) return false;
  if (!q) return true;
  const needle = q.toLowerCase();
  return [item.title, item.description, item.filename, item.category]
    .some((field) => String(field || '').toLowerCase().includes(needle));
}

export function createApp({ store, limitBytes, now = () => new Date().toISOString() }) {
  if (!store) throw new Error('createApp needs a store');

  async function allItems() {
    return (await store.listMeta()).sort(newestFirst);
  }

  async function handleUpload(request, url) {
    const p = url.searchParams;
    const filename = clean(p.get('filename'), MAX.filename) || 'file';
    const title = clean(p.get('title'), MAX.title) || filename;
    const category = clean(p.get('category'), MAX.category) || 'Uncategorised';
    const description = clean(p.get('description'), MAX.description);
    const contentType = clean(request.headers.get('content-type'), 120) || 'application/octet-stream';

    if (!request.body) {
      return json(400, {
        ok: false,
        error: 'No file arrived. Choose a file and try again.',
      });
    }

    const usedBefore = await store.totalBytes();
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > 0 && usedBefore + declared > limitBytes) {
      return json(507, {
        ok: false,
        error: `The store is full. This file is ${formatSize(declared)}, and the store already holds `
          + `${formatSize(usedBefore)} of its ${formatSize(limitBytes)} limit. Nothing was saved.`,
        size: declared,
        usedBytes: usedBefore,
        limitBytes,
      });
    }

    const id = newId();
    let stored;
    try {
      stored = await store.putFile(id, request.body, { contentType });
    } catch (err) {
      await store.delFile(id).catch(() => {});
      return json(500, {
        ok: false,
        error: 'The upload did not finish, so nothing was saved. Check the connection and try again.',
        detail: String(err && err.message ? err.message : err),
      });
    }

    if (!stored || !stored.size) {
      await store.delFile(id).catch(() => {});
      return json(400, {
        ok: false,
        error: 'The file was empty, so nothing was saved.',
      });
    }

    const usedAfter = usedBefore + stored.size;
    if (usedAfter > limitBytes) {
      await store.delFile(id).catch(() => {});
      return json(507, {
        ok: false,
        error: `The store is full. This file is ${formatSize(stored.size)}, and the store already holds `
          + `${formatSize(usedBefore)} of its ${formatSize(limitBytes)} limit. Nothing was saved.`,
        size: stored.size,
        usedBytes: usedBefore,
        limitBytes,
      });
    }

    const item = {
      id,
      title,
      category,
      description,
      filename,
      contentType,
      size: stored.size,
      uploadedAt: now(),
    };
    await store.putMeta(id, item);
    return json(201, {
      ok: true,
      item,
      pageUrl: `/item/${id}`,
      downloadUrl: downloadPath(item),
    });
  }

  async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    if (method === 'GET' && path === '/') {
      const q = clean(url.searchParams.get('q'), 120);
      const category = clean(url.searchParams.get('category'), MAX.category);
      const all = await allItems();
      const items = all.filter((item) => matches(item, q, category));
      const categories = [...new Set(all.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      return html(200, renderLibrary({ items, categories, q, category, totalCount: all.length }));
    }

    if (method === 'GET' && path.startsWith('/item/')) {
      const id = decodeURIComponent(path.slice('/item/'.length));
      const item = await store.getMeta(id);
      if (!item) {
        return html(404, renderMessage({
          title: 'File not found - CSR Resource Library',
          heading: 'That file is not here',
          message: 'It may have been deleted. The full list is on the home page.',
        }));
      }
      return html(200, renderItem({ item }));
    }

    if (method === 'GET' && path.startsWith('/file/')) {
      const rest = path.slice('/file/'.length).split('/');
      const id = decodeURIComponent(rest[0] || '');
      const item = await store.getMeta(id);
      const file = item ? await store.getFile(id) : null;
      if (!item || !file) {
        return new Response('That file is not here. It may have been deleted.\n', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      const safeName = String(item.filename).replace(/["\\\r\n]/g, '_');
      return new Response(file.stream, {
        status: 200,
        headers: {
          'content-type': item.contentType || 'application/octet-stream',
          'content-length': String(file.size),
          'content-disposition': `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(item.filename)}`,
          'cache-control': 'public, max-age=300',
        },
      });
    }

    if (path === '/api/items' && method === 'GET') {
      const q = clean(url.searchParams.get('q'), 120);
      const category = clean(url.searchParams.get('category'), MAX.category);
      const all = await allItems();
      const items = all.filter((item) => matches(item, q, category));
      return json(200, {
        ok: true,
        count: items.length,
        total: all.length,
        categories: [...new Set(all.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
        items,
      });
    }

    if (path === '/api/config' && method === 'GET') {
      const usedBytes = await store.totalBytes();
      return json(200, {
        ok: true,
        store: store.kind,
        usedBytes,
        limitBytes,
        maxUploadBytes: null,
        itemCount: (await store.listMeta()).length,
      });
    }

    if (path === '/api/upload' && method === 'POST') {
      return handleUpload(request, url);
    }

    if (path.startsWith('/api/item/') && (method === 'DELETE' || method === 'POST')) {
      const id = decodeURIComponent(path.slice('/api/item/'.length));
      const item = await store.getMeta(id);
      if (!item) {
        return json(404, { ok: false, error: 'That file is already gone.' });
      }
      await store.delFile(id);
      await store.delMeta(id);
      return json(200, { ok: true, deleted: { id: item.id, title: item.title } });
    }

    return json(404, { ok: false, error: 'No such address.' });
  }

  return handle;
}
