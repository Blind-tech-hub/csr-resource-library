// Exercises the Cloudflare store (D1 for records, KV for bytes) against fake
// bindings that implement the same calls, so the driver logic is tested here
// even though there is no Cloudflare account in this sandbox.
import { createApp } from '../api/app.js';
import { cfStore } from '../api/store-cf.js';
import crypto from 'node:crypto';

let failures = 0;
let passes = 0;
function check(name, condition, extra) {
  if (condition) { passes += 1; console.log(`PASS  ${name}`); }
  else { failures += 1; console.log(`FAIL  ${name}${extra ? ` :: ${extra}` : ''}`); }
}

function fakeKV() {
  const map = new Map();
  return {
    store: map,
    async put(key, value, opts) {
      let bytes;
      if (value instanceof ReadableStream) {
        bytes = new Uint8Array(await new Response(value).arrayBuffer());
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else {
        bytes = new TextEncoder().encode(String(value));
      }
      map.set(key, { bytes, metadata: (opts && opts.metadata) || null });
    },
    async getWithMetadata(key) {
      const entry = map.get(key);
      if (!entry) return { value: null, metadata: null };
      return { value: new Response(entry.bytes).body, metadata: entry.metadata };
    },
    async delete(key) { map.delete(key); },
  };
}

function fakeD1() {
  const rows = new Map();
  const api = {
    rows,
    prepare(sql) {
      const text = sql.replace(/\s+/g, ' ').trim();
      const statement = {
        args: [],
        bind(...args) { statement.args = args; return statement; },
        async run() {
          if (/^CREATE TABLE/i.test(text)) return { success: true };
          if (/^INSERT OR REPLACE INTO items/i.test(text)) {
            const [id, title, category, description, filename, content_type, size, uploaded_at] = statement.args;
            rows.set(id, { id, title, category, description, filename, content_type, size, uploaded_at });
            return { success: true };
          }
          if (/^DELETE FROM items WHERE id/i.test(text)) {
            rows.delete(statement.args[0]);
            return { success: true };
          }
          throw new Error(`fake D1 cannot run: ${text}`);
        },
        async first() {
          if (/^SELECT \* FROM items WHERE id/i.test(text)) {
            return rows.get(statement.args[0]) || null;
          }
          throw new Error(`fake D1 cannot run: ${text}`);
        },
        async all() {
          if (/^SELECT \* FROM items$/i.test(text)) {
            return { results: [...rows.values()] };
          }
          throw new Error(`fake D1 cannot run: ${text}`);
        },
      };
      return statement;
    },
  };
  return api;
}

function streamOf(buffer) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(buffer));
      controller.close();
    },
  });
}

async function run() {
  const kv = fakeKV();
  const db = fakeD1();
  const store = cfStore({ db, kv });
  const handle = createApp({ store, limitBytes: 1024 * 1024 });

  const bytes = crypto.randomBytes(50000);
  let res = await handle(new Request('https://example.test/api/upload?filename=toolkit.zip&title=Partner%20toolkit&category=Toolkits', {
    method: 'POST',
    headers: { 'content-type': 'application/zip' },
    body: streamOf(bytes),
    duplex: 'half',
  }));
  const uploaded = await res.json();
  check('upload through D1+KV returns 201', res.status === 201, `${res.status} ${JSON.stringify(uploaded).slice(0, 160)}`);
  check('KV write reports the real byte count', uploaded.item && uploaded.item.size === bytes.length, String(uploaded.item && uploaded.item.size));
  check('bytes landed in KV', kv.store.has(`files/${uploaded.item.id}`));
  check('record landed in D1', db.rows.has(uploaded.item.id));

  res = await handle(new Request('https://example.test/'));
  let text = await res.text();
  check('home page lists the upload', text.includes('Partner toolkit'));

  res = await handle(new Request('https://example.test/api/items'));
  const list = await res.json();
  check('api/items reads the record from D1', list.count === 1 && list.items[0].title === 'Partner toolkit');

  res = await handle(new Request(`https://example.test/file/${uploaded.item.id}/toolkit.zip`));
  const got = Buffer.from(await res.arrayBuffer());
  check('download streams the KV value back byte for byte', got.equals(bytes), `${got.length}`);
  check('download sets the right length', res.headers.get('content-length') === String(bytes.length), res.headers.get('content-length'));

  res = await handle(new Request(`https://example.test/item/${uploaded.item.id}`));
  text = await res.text();
  check('item page renders from D1', text.includes('<h1>Partner toolkit</h1>'));

  res = await handle(new Request('https://example.test/api/config'));
  const config = await res.json();
  check('config reports store used and limit', config.usedBytes === bytes.length && config.limitBytes === 1024 * 1024, JSON.stringify(config));

  // Ceiling.
  const tooBig = crypto.randomBytes(2 * 1024 * 1024);
  res = await handle(new Request('https://example.test/api/upload?filename=huge.bin&title=Huge', {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'content-length': String(tooBig.length) },
    body: streamOf(tooBig),
    duplex: 'half',
  }));
  const refused = await res.json();
  check('over the ceiling is refused with 507', res.status === 507, String(res.status));
  check('refusal names size and limit', /This file is .+ of its .+ limit/.test(refused.error || ''), refused.error);

  // Delete removes both halves.
  res = await handle(new Request(`https://example.test/api/item/${uploaded.item.id}`, { method: 'DELETE' }));
  check('delete responds ok', res.status === 200);
  check('delete removed the KV value', !kv.store.has(`files/${uploaded.item.id}`));
  check('delete removed the D1 row', !db.rows.has(uploaded.item.id));
  res = await handle(new Request('https://example.test/api/items'));
  check('list is empty after delete', (await res.json()).count === 0);

  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
