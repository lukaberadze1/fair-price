/* Product pictures: one AI picture per product, all in the same shop-photo style (looks.js), so a picture never
   gives away which products are real. Made once with Workers AI (FLUX) and kept in KV MEDIA as "pic:<id>".
   Only products of today or earlier days are ever drawn or served, so an upcoming day's products can't leak.
   The cron tick warms today's and tomorrow's pictures, so players rarely wait for one. */
import { dayNum, dayProducts, LASTDAY } from "./game.js";
import { picPrompt } from "./looks.js";
import { runImage } from "./ai/providers.js";
import { HttpError } from "./util.js";

const FIRST_DAY = new Map();   // product id -> the first day it's played
for (let n = 1; n <= LASTDAY; n++) for (const p of dayProducts(n)) if (!FIRST_DAY.has(p.id)) FIRST_DAY.set(p.id, n);
export const picPath = id => "/api/pic/" + id;
const SIZE = 640;

async function make(env, id) {
  const prompt = picPrompt(id);
  if (!prompt || !env.AI || !env.MEDIA) return null;
  const lock = "piclock:" + id;
  if (await env.MEDIA.get(lock)) return null;                 // another request is drawing it right now
  await env.MEDIA.put(lock, "1", {expirationTtl: 120});
  try {
    const img = await runImage(env, {prompt, width: SIZE, height: SIZE});
    const bytes = Uint8Array.from(atob(img.b64), c => c.charCodeAt(0));
    await env.MEDIA.put("pic:" + id, bytes, {metadata: {type: img.mime}});
    return {bytes, type: img.mime};
  } catch (e) { console.error("pic", id, e); return null; }
  finally { await env.MEDIA.delete(lock).catch(() => {}); }
}
async function get(env, id) {
  if (!env.MEDIA) return null;
  const o = await env.MEDIA.getWithMetadata("pic:" + id, "arrayBuffer");
  return o.value ? {bytes: o.value, type: o.metadata?.type || "image/jpeg"} : null;
}

export async function pic(req, env, id) {
  const day = FIRST_DAY.get(id);
  if (!day || day > dayNum()) throw new HttpError(404, "Not found");
  const img = (await get(env, id)) || (await make(env, id));
  if (!img) return new Response("No picture yet", {status: 404, headers: {"cache-control": "no-store"}});
  return new Response(img.bytes, {headers: {"content-type": img.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff"}});
}

/* At each cron tick: draw at most 2 missing pictures for today and tomorrow (tomorrow's stay hidden until then). */
export async function warm(env) {
  if (!env.AI || !env.MEDIA) return;
  const d = dayNum(), todo = [...(dayProducts(d) || []), ...(dayProducts(d + 1) || [])];
  let made = 0;
  for (const p of todo) {
    if (made >= 2) break;
    if (await env.MEDIA.get("pic:" + p.id, "stream").then(s => { s?.cancel?.(); return !!s; })) continue;
    if (await make(env, p.id)) made++;
  }
}
