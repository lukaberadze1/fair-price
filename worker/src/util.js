/* Small helpers shared by every route. */
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {status, headers: {"content-type": "application/json", "cache-control": "no-store", ...headers}});

export async function body(req) {
  try { return await req.json(); } catch { throw new HttpError(400, "Bad JSON"); }
}
export async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
export function randomId(bytes = 16) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}
export const ip = req => req.headers.get("cf-connecting-ip") || "local";

/* A short-lived cache in front of expensive reads (the crowd, the day's totals), per data centre. */
export async function cached(key, seconds, make) {
  const c = typeof caches !== "undefined" ? caches.default : null;
  const url = "https://cache.fair-price.internal/" + encodeURIComponent(key);
  if (c) { const hit = await c.match(url); if (hit) return hit.json(); }
  const v = await make();
  if (c && seconds > 0) await c.put(url, new Response(JSON.stringify(v), {headers: {"cache-control": "public, max-age=" + seconds, "content-type": "application/json"}}));
  return v;
}

/* Requests per IP per minute, if the rate limit binding is set up (see wrangler.toml). */
export async function limit(env, req, what = "all") {
  if (!env.RL) return;
  const {success} = await env.RL.limit({key: what + ":" + ip(req)});
  if (!success) throw new HttpError(429, "Slow down a little and try again in a minute.");
}
