// Cloudflare store: file records in D1 (SQLite), file bytes in Workers KV.
// Same interface as store-fs.js and store-r2.js.
//   D1 keeps the list cheap: one query returns every record.
//   KV holds the bytes: one value per file, 25 MiB maximum per value on every plan.
const SCHEMA = `CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL
)`;

export function cfStore({ db, kv }) {
  let schemaReady = null;
  const ensureSchema = () => {
    if (!schemaReady) schemaReady = db.prepare(SCHEMA).run().catch((err) => {
      schemaReady = null;
      throw err;
    });
    return schemaReady;
  };

  const rowToItem = (row) => row && {
    id: row.id,
    title: row.title,
    category: row.category,
    description: row.description || '',
    filename: row.filename,
    contentType: row.content_type,
    size: Number(row.size),
    uploadedAt: row.uploaded_at,
  };

  const fileKey = (id) => `files/${id}`;

  return {
    kind: 'cloudflare-d1-kv',
    async putMeta(id, meta) {
      await ensureSchema();
      await db.prepare(
        'INSERT OR REPLACE INTO items (id, title, category, description, filename, content_type, size, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        id, meta.title, meta.category, meta.description, meta.filename,
        meta.contentType, meta.size, meta.uploadedAt,
      ).run();
    },
    async getMeta(id) {
      await ensureSchema();
      const row = await db.prepare('SELECT * FROM items WHERE id = ?').bind(id).first();
      return rowToItem(row);
    },
    async listMeta() {
      await ensureSchema();
      const { results } = await db.prepare('SELECT * FROM items').all();
      return (results || []).map(rowToItem);
    },
    async delMeta(id) {
      await ensureSchema();
      await db.prepare('DELETE FROM items WHERE id = ?').bind(id).run();
    },
    async putFile(id, body, { contentType } = {}) {
      let size = 0;
      const counted = new TransformStream({
        transform(chunk, controller) {
          size += chunk.byteLength;
          controller.enqueue(chunk);
        },
      });
      const stream = body.pipeThrough(counted);
      await kv.put(fileKey(id), stream, {
        metadata: { contentType: contentType || 'application/octet-stream' },
      });
      return { size, contentType: contentType || 'application/octet-stream' };
    },
    async getFile(id) {
      const got = await kv.getWithMetadata(fileKey(id), { type: 'stream' });
      if (!got || !got.value) return null;
      const meta = await this.getMeta(id);
      return { stream: got.value, size: meta ? meta.size : null };
    },
    async delFile(id) {
      await kv.delete(fileKey(id));
    },
    async totalBytes() {
      const all = await this.listMeta();
      return all.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    },
  };
}
