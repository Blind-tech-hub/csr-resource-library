// Cloudflare Workers entry (Workers with Static Assets, the shape Cloudflare now
// recommends for new projects). The same handler also runs on a Node host through
// server.js, and on Pages through functions/[[path]].js.
import { createApp } from './api/app.js';
import { cfStore } from './api/store-cf.js';

export default {
  async fetch(request, env) {
    const limitBytes = Number(env.STORE_LIMIT_BYTES || 1024 * 1024 * 1024);
    const store = cfStore({ db: env.DB, kv: env.FILES });
    const handle = createApp({ store, limitBytes });
    return handle(request);
  },
};
