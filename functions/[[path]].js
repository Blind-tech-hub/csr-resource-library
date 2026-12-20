// Cloudflare Pages Functions entry. One catch-all route: static files in public/
// are served by Pages itself, and anything that reaches here goes to the API.
import { createApp } from '../api/app.js';
import { r2Store } from '../api/store-r2.js';

export async function onRequest(context) {
  const { request, env } = context;
  const limitBytes = Number(env.STORE_LIMIT_BYTES || 10 * 1024 * 1024 * 1024);
  const store = r2Store(env.BUCKET);
  const handle = createApp({ store, limitBytes });
  return handle(request);
}
