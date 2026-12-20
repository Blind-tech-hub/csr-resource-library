// End-to-end check against a real running server, on a throwaway data directory.
// Run with: npm test
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

let failures = 0;
let passes = 0;
function check(name, condition, extra) {
  if (condition) {
    passes += 1;
    console.log(`PASS  ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL  ${name}${extra ? ` :: ${extra}` : ''}`);
  }
}

function startServer(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
      if (out.includes('Library:')) resolve(child);
    });
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.on('exit', (code) => reject(new Error(`server exited ${code}: ${out}`)));
    setTimeout(() => reject(new Error('server did not start in time')), 8000);
  });
}

const big = crypto.randomBytes(2 * 1024 * 1024);

async function run() {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'csr-library-'));
  const port = 3111;
  const base = `http://127.0.0.1:${port}`;
  const server = await startServer({ PORT: String(port), DATA_DIR: dataDir });

  try {
    // Public library, empty state, no JavaScript involved.
    let res = await fetch(`${base}/`);
    let text = await res.text();
    check('home page responds 200', res.status === 200, String(res.status));
    check('home page has a skip link', text.includes('class="skip-link" href="#main"'));
    check('home page has one h1', (text.match(/<h1/g) || []).length === 1);
    check('home page has a labelled search field', text.includes('<label for="q">') && text.includes('id="q"'));
    check('home page has a labelled category select', text.includes('<label for="category">'));
    check('empty state is shown', text.includes('No files have been uploaded yet.'));
    check('Telegram bot link is present', text.includes('https://t.me/CSRResourcesbot'));
    check('library script is deferred, not required', text.includes('/library.js" defer'));

    // Uploader page.
    res = await fetch(`${base}/admin/`);
    text = await res.text();
    check('uploader responds 200', res.status === 200, String(res.status));
    check('uploader labels the file input', text.includes('<label for="file">'));
    check('uploader labels the title input', text.includes('<label for="title">'));
    check('uploader has a live status region', text.includes('role="status" aria-live="polite"'));
    check('uploader has a no-JavaScript note', text.includes('<noscript>'));
    check('uploader says anyone with the link can upload', text.includes('Anyone with this page can upload and delete'));

    // Upload.
    res = await fetch(`${base}/api/upload?filename=annual-report.pdf&title=Annual%20Report%202026&category=Reports&description=Year%20in%20review`, {
      method: 'POST',
      headers: { 'content-type': 'application/pdf' },
      body: big,
    });
    const uploaded = await res.json();
    check('upload returns 201', res.status === 201, `${res.status} ${JSON.stringify(uploaded).slice(0, 200)}`);
    check('upload returns the public page path', uploaded.pageUrl && uploaded.pageUrl.startsWith('/item/'), uploaded.pageUrl);
    check('upload returns the download path', uploaded.downloadUrl && uploaded.downloadUrl.startsWith('/file/'), uploaded.downloadUrl);
    const id = uploaded.item && uploaded.item.id;
    check('upload reports the real size', uploaded.item && uploaded.item.size === big.length, String(uploaded.item && uploaded.item.size));

    // It shows up on the public site straight away.
    res = await fetch(`${base}/`);
    text = await res.text();
    check('new file appears on the home page', text.includes('Annual Report 2026'));
    check('home page shows the category', text.includes('Reports'));
    check('home page shows a download link', text.includes(`/file/${id}/annual-report.pdf`));

    // Item page.
    res = await fetch(`${base}${uploaded.pageUrl}`);
    text = await res.text();
    check('item page responds 200', res.status === 200);
    check('item page shows the title as a heading', text.includes('<h1>Annual Report 2026</h1>'));
    check('item page shows the description', text.includes('Year in review'));
    check('item page shows the size', text.includes('2.0 MB'));

    // Download returns the exact bytes.
    res = await fetch(`${base}${uploaded.downloadUrl}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    check('download responds 200', res.status === 200);
    check('download returns the exact bytes', bytes.length === big.length && bytes.equals(big), `${bytes.length}`);
    check('download is an attachment', (res.headers.get('content-disposition') || '').includes('attachment'));

    // Search and category filter, server-rendered (works with JavaScript off).
    res = await fetch(`${base}/?q=annual`);
    text = await res.text();
    check('search finds the file without JavaScript', text.includes('Annual Report 2026'));
    res = await fetch(`${base}/?q=nothingmatchesthis`);
    text = await res.text();
    check('search with no match shows the empty message', text.includes('No files match your search'));
    res = await fetch(`${base}/?category=Reports`);
    text = await res.text();
    check('category filter finds the file', text.includes('Annual Report 2026'));
    res = await fetch(`${base}/?category=Toolkits`);
    text = await res.text();
    check('wrong category hides the file', !text.includes('Annual Report 2026'));

    // JSON API used by the uploader list and the live search.
    res = await fetch(`${base}/api/items`);
    const list = await res.json();
    check('api/items lists the file', list.count === 1 && list.items[0].title === 'Annual Report 2026');
    check('api/items lists categories', Array.isArray(list.categories) && list.categories.includes('Reports'));
    res = await fetch(`${base}/api/config`);
    const config = await res.json();
    check('api/config reports used and limit', config.usedBytes === big.length && config.limitBytes > 0, JSON.stringify(config));

    // Unknown item.
    res = await fetch(`${base}/item/doesnotexist`);
    check('unknown item page is a friendly 404', res.status === 404);
    text = await res.text();
    check('404 page offers the way back', text.includes('Back to all files'));

    // Empty upload is refused.
    res = await fetch(`${base}/api/upload?filename=empty.txt`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: Buffer.alloc(0) });
    check('empty file is refused', res.status === 400, String(res.status));

    // Delete works, on a file of any size.
    res = await fetch(`${base}/api/item/${id}`, { method: 'DELETE' });
    const deleted = await res.json();
    check('delete responds ok', res.status === 200 && deleted.ok === true, JSON.stringify(deleted));
    res = await fetch(`${base}/api/items`);
    check('file is gone after delete', (await res.json()).count === 0);
    res = await fetch(`${base}${uploaded.downloadUrl}`);
    check('download is gone after delete', res.status === 404);
    res = await fetch(`${base}${uploaded.pageUrl}`);
    check('item page is gone after delete', res.status === 404);

    // Static assets.
    res = await fetch(`${base}/style.css`);
    check('stylesheet is served', res.status === 200 && (res.headers.get('content-type') || '').includes('text/css'));
    res = await fetch(`${base}/admin.js`);
    check('uploader script is served', res.status === 200 && (res.headers.get('content-type') || '').includes('javascript'));

    // Unlabelled controls and text-in-image checks over both pages.
    const pages = await Promise.all(['/', '/admin/'].map((p) => fetch(`${base}${p}`).then((r) => r.text())));
    const all = pages.join('\n');
    check('no <img> tags at all, so no text in images', !/<img/i.test(all));
    check('no icon-only buttons', !/<button[^>]*>\s*(<svg|<i |&nbsp;)\s*<\/button>/i.test(all));
    const inputs = [...all.matchAll(/<(input|select|textarea)\b[^>]*>/gi)].map((m) => m[0]);
    const unlabelled = inputs.filter((tag) => {
      const idMatch = tag.match(/id="([^"]+)"/);
      if (!idMatch) return true;
      return !all.includes(`for="${idMatch[1]}"`) && !/aria-label=/.test(tag);
    });
    check('every form control has a label', unlabelled.length === 0, unlabelled.join(' | '));
  } finally {
    server.kill();
    await rm(dataDir, { recursive: true, force: true });
  }

  // Store ceiling: a second server with a tiny limit.
  const smallDir = await mkdtemp(path.join(tmpdir(), 'csr-small-'));
  const port2 = 3112;
  const base2 = `http://127.0.0.1:${port2}`;
  const server2 = await startServer({ PORT: String(port2), DATA_DIR: smallDir, STORE_LIMIT_BYTES: '100000' });
  try {
    let res = await fetch(`${base2}/api/upload?filename=big.bin&title=Too%20big`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: crypto.randomBytes(200000),
    });
    const data = await res.json();
    check('over the store limit is refused with 507', res.status === 507, String(res.status));
    check('refusal names the file size and the limit', /This file is .+ and the store already holds .+ of its .+ limit/.test(data.error || ''), data.error);
    check('refusal says nothing was saved', (data.error || '').includes('Nothing was saved'));
    res = await fetch(`${base2}/api/items`);
    check('nothing was stored after the refusal', (await res.json()).count === 0);
  } finally {
    server2.kill();
    await rm(smallDir, { recursive: true, force: true });
  }

  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
