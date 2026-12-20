// Builds the static site at the repo root from items/index.json and the files in
// site/. Run it after changing templates, or when the repo is set up for the
// first time:
//   node build/build.mjs
// The uploader does the same work in the browser on every upload, so a normal
// upload never needs this script.
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  renderIndex, renderCategory, renderItem, renderNotFound, slugify,
} from '../site/render.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const owner = process.env.REPO_OWNER || 'beyondthedark8564-boop';
const repo = process.env.REPO_NAME || 'csr-resource-library';
const branch = process.env.REPO_BRANCH || 'main';

async function write(relPath, content) {
  const target = path.join(root, relPath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
  console.log(`wrote ${relPath}`);
}

async function copy(from, to) {
  const target = path.join(root, to);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, from), target);
  console.log(`copied ${to}`);
}

async function run() {
  const items = JSON.parse(await readFile(path.join(root, 'items/index.json'), 'utf8'));
  const sorted = items.slice().sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
  const categories = [...new Set(sorted.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  await write('index.html', renderIndex({ items: sorted, categories, base: '' }));

  for (const item of sorted) {
    await write(`item/${item.id}.html`, renderItem({ item, base: '../' }));
  }
  for (const category of categories) {
    await write(`c/${slugify(category)}.html`, renderCategory({
      items: sorted.filter((item) => item.category === category),
      category,
      categories,
      base: '../',
    }));
  }

  await write('404.html', renderNotFound({ base: '/' }));
  await write('.nojekyll', '');
  await write('config.json', `${JSON.stringify({ owner, repo, branch }, null, 2)}\n`);

  await copy('site/style.css', 'style.css');
  await copy('site/library.js', 'library.js');
  await copy('site/render.js', 'render.js');
  await copy('site/github.js', 'github.js');
  await copy('site/admin/index.html', 'admin/index.html');
  await copy('site/admin/admin.js', 'admin/admin.js');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
