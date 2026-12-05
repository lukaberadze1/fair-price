/* Product pictures: one AI picture per product, all in the same shop-photo style (looks.js), so a picture never
   gives away which products are real. Made once with Workers AI (FLUX) and kept in KV MEDIA as "pic:<id>".
   Only products of today or earlier days are ever drawn or served, so an upcoming day's products can't leak.
   The cron tick warms today's and tomorrow's pictures, so players rarely wait for one. */
import { dayNum, dayDate, dayProducts, LASTDAY } from "./game.js";
import { picPrompt } from "./looks.js";
import { runImage } from "./ai/providers.js";
import { HttpError, json } from "./util.js";
import { account } from "./accounts.js";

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
    if (await env.MEDIA.get("pic:" + id, "stream").then(x => { x?.cancel?.(); return !!x; })) return null;   // a hand-made one arrived meanwhile
    await env.MEDIA.put("pic:" + id, bytes, {metadata: {type: img.mime, src: "ai"}});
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
  // an hour, not forever: a hand-made picture can replace the AI one later
  return new Response(img.bytes, {headers: {"content-type": img.type, "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff"}});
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

/* ---------------- hand-made pictures (admin) ----------------
   An admin can upload their own picture for any product, upcoming ones included; it replaces the AI one.
   Admin only, because the list shows upcoming days. */
async function admin(req, env) { const a = await account(req, env); if (a.role !== "admin") throw new HttpError(403, "Admins only."); return a; }
export async function adminList(req, env) {
  await admin(req, env);
  const url = new URL(req.url), from = Math.max(1, +url.searchParams.get("from") || dayNum()), to = Math.min(LASTDAY, from + 6);
  const days = [];
  for (let n = from; n <= to; n++) {
    const items = [];
    for (const p of dayProducts(n) || []) {
      const m = env.MEDIA ? (await env.MEDIA.getWithMetadata("pic:" + p.id, "stream")) : {};
      m.value?.cancel?.();
      items.push({id: p.id, name: p.name, prompt: picPrompt(p.id), has: m.value ? (m.metadata?.src || "ai") : null});
    }
    days.push({day: n, date: dayDate(n), items});
  }
  return json({today: dayNum(), lastDay: LASTDAY, days});
}
export async function adminGet(req, env, id) {
  await admin(req, env);
  const img = await get(env, id);
  if (!img) throw new HttpError(404, "No picture yet");
  return new Response(img.bytes, {headers: {"content-type": img.type, "cache-control": "no-store"}});
}
export async function adminPut(req, env, id) {
  await admin(req, env);
  if (!FIRST_DAY.has(id)) throw new HttpError(404, "No such product");
  if (!env.MEDIA) throw new HttpError(500, "No storage for pictures is set up.");
  const form = await req.formData().catch(() => null), f = form && form.get("file");
  if (!f || typeof f === "string" || !/^image\/(png|jpeg|webp)$/.test(f.type)) throw new HttpError(400, "A PNG, JPEG or WebP picture, please.");
  if (f.size > 4e6) throw new HttpError(400, "That picture is too big (max 4 MB).");
  await env.MEDIA.put("pic:" + id, await f.arrayBuffer(), {metadata: {type: f.type, src: "hand"}});
  return json({ok: true, id, has: "hand"});
}
export async function adminDelete(req, env, id) {
  await admin(req, env);
  if (env.MEDIA) await env.MEDIA.delete("pic:" + id);
  return json({ok: true, id, has: null});
}
