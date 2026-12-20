// HTML rendering for the public library. Server-rendered so the list and search
// work with JavaScript turned off.

export function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

export function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function downloadPath(item) {
  const name = encodeURIComponent(item.filename || 'file');
  return `/file/${encodeURIComponent(item.id)}/${name}`;
}

function shell({ title, body, description }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">` : ''}
<link rel="stylesheet" href="/style.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to main content</a>
<header class="site-header">
<p class="site-name">CSR Resource Library</p>
<nav aria-label="Main">
<ul class="nav">
<li><a href="/">All files</a></li>
<li><a href="/admin/">Upload a file</a></li>
<li><a href="https://t.me/CSRResourcesbot" rel="noopener">Telegram: @CSRResourcesbot</a></li>
</ul>
</nav>
</header>
<main id="main" tabindex="-1">
${body}
</main>
<footer class="site-footer">
<p>Everyone can download these files. The same files are sent by the <a href="https://t.me/CSRResourcesbot" rel="noopener">CSR Resources Telegram bot</a>.</p>
</footer>
<script src="/library.js" defer></script>
</body>
</html>`;
}

function itemSummary(item) {
  return `<li class="item">
<h3><a href="/item/${encodeURIComponent(item.id)}">${esc(item.title)}</a></h3>
<p class="meta"><span class="category">${esc(item.category || 'Uncategorised')}</span> &middot; ${esc(formatSize(item.size))} &middot; <time datetime="${esc(item.uploadedAt)}">${esc(formatDate(item.uploadedAt))}</time></p>
${item.description ? `<p class="snippet">${esc(item.description)}</p>` : ''}
<p class="actions"><a href="${esc(downloadPath(item))}" download>Download ${esc(item.filename)}</a> <span class="size">(${esc(formatSize(item.size))})</span></p>
</li>`;
}

export function renderLibrary({ items, categories, q, category, totalCount }) {
  const filtered = Boolean(q || category);
  const options = categories
    .map((c) => `<option value="${esc(c)}"${c === category ? ' selected' : ''}>${esc(c)}</option>`)
    .join('');
  const countText = items.length === totalCount
    ? `${totalCount} ${totalCount === 1 ? 'file' : 'files'}`
    : `${items.length} of ${totalCount} files`;
  const body = `<h1>All files</h1>
<p class="lede">Free resources for CSR teams. Search, or pick a category.</p>
<form class="filters" method="get" action="/" role="search">
<div class="field">
<label for="q">Search by title or description</label>
<input type="search" id="q" name="q" value="${esc(q)}" autocomplete="off">
</div>
<div class="field">
<label for="category">Category</label>
<select id="category" name="category">
<option value="">All categories</option>
${options}
</select>
</div>
<div class="field actions">
<button type="submit">Show results</button>
${filtered ? '<a class="clear" href="/">Clear search and filters</a>' : ''}
</div>
</form>
<p id="status" role="status" aria-live="polite" class="status"></p>
<h2 id="count">${esc(countText)}</h2>
${items.length === 0
    ? `<p class="empty">${filtered
      ? 'No files match your search. Try a shorter word, or clear the search.'
      : 'No files have been uploaded yet.'}</p>`
    : `<ul class="items" id="items">\n${items.map(itemSummary).join('\n')}\n</ul>`}
`;
  return shell({ title: 'CSR Resource Library', body, description: 'Free CSR resources to download.' });
}

export function renderItem({ item }) {
  const body = `<article class="single">
<h1>${esc(item.title)}</h1>
<dl class="details">
<dt>Category</dt><dd>${esc(item.category || 'Uncategorised')}</dd>
<dt>File name</dt><dd>${esc(item.filename)}</dd>
<dt>Size</dt><dd>${esc(formatSize(item.size))}</dd>
<dt>Uploaded</dt><dd><time datetime="${esc(item.uploadedAt)}">${esc(formatDate(item.uploadedAt))}</time></dd>
</dl>
${item.description ? `<h2>About this file</h2>\n<p>${esc(item.description)}</p>` : ''}
<p class="download"><a class="button" href="${esc(downloadPath(item))}" download>Download ${esc(item.filename)}</a></p>
<p><a href="/">Back to all files</a></p>
</article>`;
  return shell({ title: `${item.title} - CSR Resource Library`, body, description: item.description || '' });
}

export function renderMessage({ title, heading, message }) {
  const body = `<h1>${esc(heading)}</h1>
<p>${esc(message)}</p>
<p><a href="/">Back to all files</a></p>`;
  return shell({ title, body });
}
