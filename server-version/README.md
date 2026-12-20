# CSR Resource Library

Two sites in one small app, sharing one store.

1. **The public library** (`/`) - anyone can browse, search, filter and download. No login.
2. **The uploader** (`/admin/`) - open, no password. Upload with real progress, see everything that is up, delete anything.

Plain HTML, CSS and JavaScript. One small API. No framework, no build step, no dependencies.

## What each page does

| Address | What it is |
| --- | --- |
| `/` | All files, newest first. Search box and category filter. The list and the search are rendered by the server, so they work with JavaScript turned off. With JavaScript on, the search also filters as you type and announces how many files match. |
| `/item/<id>` | One file's own page: title, category, file name, size, upload date, description, and the download button. |
| `/file/<id>/<name>` | The download itself, sent as an attachment with its original file name. |
| `/admin/` | The uploader: choose a file, title, category, description, then Upload. A progress bar and a polite live region say when an upload starts, how far it has got, when it is live (with the public link) and when it fails. Below the form is a table of everything uploaded, with the public link and a Delete button for each row, plus how much of the store is used. |
| `GET /api/items` | JSON list. `?q=` and `?category=` filter it. |
| `GET /api/config` | JSON: store used, store limit, file count. |
| `POST /api/upload` | The upload itself. File bytes are the request body; `filename`, `title`, `category` and `description` are query parameters. |
| `DELETE /api/item/<id>` | Deletes the file and its record. |

## Accessibility choices

- One `h1` per page, real `h2`/`h3` below it, and a skip link to `#main` on every page.
- Every control has a visible `<label>`; no placeholder-as-label, no icon-only buttons, no images at all (so no text in images).
- Status, progress and results go through `role="status"` / `aria-live="polite"` in short sentences: "Upload started", "Uploading. 50 per cent of 12.4 MB sent", "Upload finished. X is live at ...", or the plain reason it failed.
- Progress is announced at 25, 50 and 75 per cent, not on every tick, so a screen reader is not flooded.
- Nothing depends on hover or colour alone; links are underlined; focus outlines are 3px solid.
- Contrast: body text 17.8:1, links 10.0:1, error text 10.0:1, success text 9.1:1, borders 7.5:1 against white.
- Text is 125% of the browser default, and the layout is one column on a phone.
- Delete asks for confirmation first and names the file.
- The uploader page says in plain words that anyone with the link can upload and delete.

## The store

Files are bytes plus **one small record per file**. Three drivers implement the same interface:

- `api/store-fs.js` - a folder on disk (`meta/<id>.json`, `files/<id>`). Used by `server.js`. Works on any host with a writable disk.
- `api/store-cf.js` - Cloudflare: records in **D1** (SQLite) and bytes in **Workers KV**. Used by `worker.js`. Both are on the free plan and need no card.
- `api/store-r2.js` - a Cloudflare R2 bucket through a binding, for when a card is available and files bigger than 25 MB are wanted.

One record per file, not one big index file, so two uploads at the same moment cannot overwrite each other's metadata.

Why D1 and KV on Cloudflare rather than KV alone: KV cannot list cheaply, and a free Worker gets 50 subrequests per request, so a file list built from KV breaks at around 40 files. D1 returns the whole list in one query. KV holds only the bytes, 25 MiB per value.

**Why not Vercel Blob:** the Vercel route is on hold. **Why not a database:** nothing here needs one, and a database would mean another account.

**Cloudflare R2 caveat:** the free tier is 10 GB of storage with free downloads, but turning R2 on requires a payment method on the account, even if you never leave the free tier. That is Cloudflare's rule, not this app's.

## The real ceilings

The app itself has no per-file size cap and no rate limit. What it does meet:

| Where | Ceiling | What the uploader says |
| --- | --- | --- |
| The store | `STORE_LIMIT_BYTES`: 10 GiB default, 1 GiB in `wrangler.jsonc` (the KV free-plan ceiling) | "The store is full. This file is X, and the store already holds Y of its Z limit. Nothing was saved." |
| Workers KV, per file | 25 MiB per value, on every plan | The store refuses the write and the uploader reports the failure with the file size. |
| Cloudflare free plan | 100 MB per request, enforced by Cloudflare before the app sees it (only reachable on R2, not on KV) | Cloudflare returns 413; the uploader says the server refused it because it is bigger than the server's own upload limit, names the file size, and says nothing was saved. |
| A Node host | No limit in the code. Whatever the host's reverse proxy allows (nginx defaults to 1 MB, so it has to be raised). | A 413 from the proxy is reported the same way. |
| Vercel, if ever used | 4.5 MB request body per function | Same 413 message. |

**Chunking:** not needed up to 100 MB on Cloudflare, because the file is streamed to storage in one request and never buffered in memory. Above 100 MB on Cloudflare the request is refused before the app runs, so large files would need splitting into parts - that is real work, and it is only needed if he wants to store single files over 100 MB.

## Run it locally

```
cd csr-library
node server.js
```

- Library: http://localhost:3000/
- Uploader: http://localhost:3000/admin/
- Data goes to `./data` (change with `DATA_DIR`).
- `PORT` and `STORE_LIMIT_BYTES` are also environment variables.
- `npm test` runs 51 end-to-end checks against a throwaway data directory.

## Deploy

**Any Node host with a disk** (Render, Koyeb, Fly, a VPS):

```
npm start
```

Set `DATA_DIR` to a mounted persistent disk, and `STORE_LIMIT_BYTES` to that disk's real size. Nothing else to configure.

**Cloudflare Workers with Static Assets** (free plan, no card):

```
npx wrangler kv namespace create FILES     # copy the id into wrangler.jsonc
npx wrangler d1 create csr-library         # copy the database_id into wrangler.jsonc
npx wrangler deploy
```

The `items` table is created by the app on its first request, so there is no migration step. Sign in with `npx wrangler login`, or set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` for a headless deploy.

Limits on that free path: 1 GB of files in total, 25 MB per file, 1,000 uploads a day, 100,000 requests a day, and a new upload can take up to about 60 seconds to appear for other people because KV is cached for at least 30 seconds.

**Cloudflare Pages** (the older shape, still works): `npx wrangler pages deploy public` with `functions/[[path]].js` and an R2 bucket bound as `BUCKET`. R2 needs a payment method on the account. Free tier: 10 GB storage, free downloads, 100 MB per request.

**GitHub Pages:** static files only, no server code. The uploader cannot work there, and the library cannot render its own list without JavaScript. Details in the report.

## What is not verified

- No Cloudflare account exists here, so nothing has been deployed. The D1 + KV driver (`api/store-cf.js`) is tested end to end against fake bindings that implement the same calls (`test/cf.mjs`, 16 checks), and the filesystem driver against a real server (`test/smoke.mjs`, 51 checks). The R2 driver is untested.
- No real screen reader was driven against the pages. The structure, labels, live regions and contrast were checked in the HTML and in a headless browser.
- Deleting a file does not remove it from any CDN cache that has already served it.
