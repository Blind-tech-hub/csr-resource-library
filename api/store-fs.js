// Filesystem store. Node 18+ or any host with a writable disk.
// Layout under root:
//   meta/<id>.json   one record per file (title, category, size, date)
//   files/<id>       the file bytes
// One record per file means two uploads at the same moment cannot overwrite each other's metadata.
import { mkdir, readFile, writeFile, readdir, unlink, rename } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export function fsStore(root) {
  const metaDir = path.join(root, 'meta');
  const fileDir = path.join(root, 'files');
  const tmpDir = path.join(root, 'tmp');
  const ready = (async () => {
    await mkdir(metaDir, { recursive: true });
    await mkdir(fileDir, { recursive: true });
    await mkdir(tmpDir, { recursive: true });
  })();
  const metaPath = (id) => path.join(metaDir, `${id}.json`);
  const filePath = (id) => path.join(fileDir, id);

  return {
    kind: 'filesystem',
    async putMeta(id, meta) {
      await ready;
      const tmp = path.join(tmpDir, `${id}.json`);
      await writeFile(tmp, JSON.stringify(meta, null, 2));
      await rename(tmp, metaPath(id));
    },
    async getMeta(id) {
      await ready;
      try {
        return JSON.parse(await readFile(metaPath(id), 'utf8'));
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },
    async listMeta() {
      await ready;
      const names = await readdir(metaDir);
      const out = [];
      for (const name of names) {
        if (!name.endsWith('.json')) continue;
        try {
          out.push(JSON.parse(await readFile(path.join(metaDir, name), 'utf8')));
        } catch {
          // A half-written record is skipped rather than breaking the whole list.
        }
      }
      return out;
    },
    async delMeta(id) {
      await ready;
      await unlink(metaPath(id)).catch(() => {});
    },
    // body: a web ReadableStream (from the request) or a Buffer.
    async putFile(id, body, { contentType } = {}) {
      await ready;
      const tmp = path.join(tmpDir, `${id}-${crypto.randomBytes(4).toString('hex')}`);
      let size = 0;
      if (Buffer.isBuffer(body) || body instanceof Uint8Array) {
        const buf = Buffer.from(body);
        await writeFile(tmp, buf);
        size = buf.length;
      } else {
        const src = Readable.fromWeb(body);
        src.on('data', (chunk) => { size += chunk.length; });
        await pipeline(src, createWriteStream(tmp));
      }
      await rename(tmp, filePath(id));
      return { size, contentType: contentType || 'application/octet-stream' };
    },
    async getFile(id) {
      await ready;
      try {
        const { createReadStream } = await import('node:fs');
        const { stat } = await import('node:fs/promises');
        const info = await stat(filePath(id));
        return { stream: Readable.toWeb(createReadStream(filePath(id))), size: info.size };
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },
    async delFile(id) {
      await ready;
      await unlink(filePath(id)).catch(() => {});
    },
    async totalBytes() {
      const all = await this.listMeta();
      return all.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    },
  };
}
