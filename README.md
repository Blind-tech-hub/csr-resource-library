# CSR Resource Library

Two sites in one GitHub repository, served by GitHub Pages.

- **The public library** - anyone can browse, search, filter and download. No login.
- **The uploader** - open page, no password. It writes to this repository through the GitHub API with a token kept in the browser.

Plain HTML, CSS and JavaScript. No framework, no build step on your side, no server, no cost.

## Addresses

| Page | Address |
| --- | --- |
| Library | `/` (index.html) |
| Uploader | `/admin/` |
| One file | `/item/<id>.html` |
| One category | `/c/<category>.html` |

Every link is relative, so the site works at a user address (`https://name.github.io/repo/`), at an organisation address (`https://org.github.io/`), or on a custom domain, without changing a line.

## How it works

1. The uploader asks GitHub for the current commit, then sends the file, the record (`items/index.json`), and the rebuilt HTML pages as **one commit**. Nothing is half-saved.
2. GitHub Pages publishes that commit, usually within a minute.
3. The public pages are plain HTML: the whole list is in the page, so it reads with JavaScript off. Search and the category menu narrow the list with JavaScript; with it off, every file is still listed and every category still has its own page.

## What each page does

| Address | What it is |
| --- | --- |
| `index.html` | All files, newest first, with search, a category menu, and links to each category. |
| `item/<id>.html` | One file: title, category, file name, size, upload date, description, download button. |
| `c/<category>.html` | The same list narrowed to one category, built so it works without JavaScript. |
| `admin/` | The uploader: token field, then file, title, category, description, Upload. A progress bar and a polite live region say when an upload starts, how far it has got, when it is in the library, and why it failed. Below that, every file with its public link and a Delete button. |
| `config.json` | Owner, repo and branch the uploader writes to. |

## Screen reader first

- One `h1` per page, real headings below it, a skip link to `#main` on every page.
- Every control has a visible label. No images at all, so no text in images. No icon-only buttons.
- Nothing depends on hover or colour alone. Links are underlined, focus outlines are 3px.
- Contrast measured: body text 17.8:1, links 10.0:1, error text 10.0:1, success text 9.1:1, borders 7.5:1 against white.
- Progress and results go through `role="status" aria-live="polite"` in short sentences, at 25, 50 and 75 per cent, not on every tick.
- Text at 125% of the browser default, one column on a phone.
- Delete asks first and names the file.

## The two limits, plainly

1. **GitHub refuses any file over 100 MB through its API.** The uploader checks the size before it starts and says so in plain words. Nothing is sent.
2. **The token lives in your browser.** It is never written into this repository and never sent anywhere except GitHub. Make it a fine-grained token, limited to this one repository, with Contents: Read and write, and revoke it on GitHub whenever you like. Anyone using that browser profile while the token is saved can upload and delete.

Also worth knowing: a repository has a soft limit of about 1 GB and GitHub Pages serves up to about 100 GB a month on the free plan. A new upload shows up on the public site after GitHub rebuilds, usually inside a minute.

## Rebuilding the pages by hand

Uploads rebuild the pages themselves. Run this only if you change a template in `site/`:

```
node build/build.mjs
```

It reads `items/index.json` and `site/`, and writes `index.html`, `item/`, `c/`, `404.html`, `config.json` and the shared assets at the root.

## Folders

| Path | What it is |
| --- | --- |
| `index.html`, `item/`, `c/`, `404.html`, `style.css`, `library.js`, `render.js`, `github.js`, `admin/` | The site GitHub Pages serves. |
| `items/index.json` | The list of files. One record per file. |
| `files/<id>/<name>` | The uploaded files themselves. |
| `site/` | The templates and source for the pages above. |
| `build/build.mjs` | Rebuilds the pages from `items/` and `site/`. |
| `server-version/` | The same library as a Node or Cloudflare app with a real server. Not used by GitHub Pages. Kept because it is tested and works. |

## What is not verified

- Nothing was driven with a real screen reader; structure, labels, live regions and contrast were checked in the HTML and in a headless browser.
- GitHub Pages rebuilds after a commit in about a minute, so an upload is not instant.
