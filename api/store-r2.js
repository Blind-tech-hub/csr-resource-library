// Cloudflare R2 store, used through a Worker/Pages Functions binding (no keys, no signing).
// Same interface as store-fs.js.
export function r2Store(bucket) {
  const metaKey = (id) => `meta/${id}.json`;
  const fileKey = (id) => `files/${id}`;
  return {
    kind: 'r2',
    async putMeta(id, meta) {
      await bucket.put(metaKey(id), JSON.stringify(meta), {
        httpMetadata: { contentType: 'application/json' },
      });
    },
    async getMeta(id) {
      const obj = await bucket.get(metaKey(id));
      if (!obj) return null;
      return JSON.parse(await obj.text());
    },
    async listMeta() {
      const out = [];
      let cursor;
      do {
        const page = await bucket.list({ prefix: 'meta/', cursor });
        for (const obj of page.objects) {
          const got = await bucket.get(obj.key);
          if (got) {
            try {
              out.push(JSON.parse(await got.text()));
            } catch {
              // skip an unreadable record
            }
          }
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return out;
    },
    async delMeta(id) {
      await bucket.delete(metaKey(id));
    },
    async putFile(id, body, { contentType } = {}) {
      const res = await bucket.put(fileKey(id), body, {
        httpMetadata: { contentType: contentType || 'application/octet-stream' },
      });
      return { size: res.size, contentType: contentType || 'application/octet-stream' };
    },
    async getFile(id) {
      const obj = await bucket.get(fileKey(id));
      if (!obj) return null;
      return { stream: obj.body, size: obj.size };
    },
    async delFile(id) {
      await bucket.delete(fileKey(id));
    },
    async totalBytes() {
      const all = await this.listMeta();
      return all.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    },
  };
}
