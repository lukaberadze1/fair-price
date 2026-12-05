/* Nonsense Tank: the daily and weekly boards. Account holders post product slide shows; everyone can read;
   accounts upvote, react, comment, report and trade (market.js). 18+ posts live on separate boards. */
import { HttpError, json, body, randomId, cached } from "./util.js";
import { account, publicAccount, profile } from "./accounts.js";
import { moderate, quickCheck, Blocked } from "./ai/moderation.js";
import { addEvent, foundShares } from "./market.js";

export const WEEK0 = Date.UTC(2026, 10, 30);   // Monday 30 Nov 2026, 00:00 UTC
export const weekNum = (t = Date.now()) => Math.floor((t - WEEK0) / (7 * 864e5));
const KINDS = ["real", "concept", "joke"];
const TEMPLATES = ["problem", "product", "how", "reviews", "offer", "free"];
export const REACTIONS = ["🔥", "😂", "🤯", "💀", "💸"];
const IPO_MS = 36e5;

function blocked(env, text) {
  const words = (env.BLOCKED_WORDS || "").split(",").map(w => w.trim().toLowerCase()).filter(Boolean);
  const t = String(text).toLowerCase();
  return words.some(w => t.includes(w));
}
function cleanText(env, s, max, what, min = 0) {
  s = String(s ?? "").replace(/\s+\n/g, "\n").trim();
  if (s.length < min) throw new HttpError(400, `${what} is too short.`);
  if (s.length > max) throw new HttpError(400, `${what} can be at most ${max} characters.`);
  if (blocked(env, s)) throw new HttpError(400, `${what} has words that aren't allowed here.`);
  return s;
}
/* The same content filter as the AI tools: a word check always, plus Llama Guard on posts when Workers AI is there.
   If the AI call itself fails, the post still goes through on the word check (reports catch the rest). */
async function filter(env, text, adult, guard) {
  try { if (guard) await moderate(env, text, !!adult); else quickCheck(text, !!adult); }
  catch (e) { if (e instanceof Blocked) throw new HttpError(400, e.message); console.error("filter", e); }
}
const isAdmin = a => a && a.role === "admin";
/* What 18+ content a request may see: only signed-in adults who switched the mode on (header X-Mode: adult). */
async function viewer(req, env) {
  const a = await account(req, env, false);
  const adult = !!(a && a.adult && req.headers.get("x-mode") === "adult");
  return {a, adult: adult ? 1 : 0};
}

/* ---------------- media: pictures and short videos, in R2 if it's set up, otherwise KV ---------------- */
const TYPES = {"image/jpeg": 4e6, "image/png": 4e6, "image/webp": 4e6, "image/gif": 4e6, "video/mp4": 12e6, "video/webm": 12e6};
export async function upload(req, env) {
  const a = await account(req, env);
  const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM media WHERE account = ? AND created_at > ?").bind(a.id, Date.now() - 864e5).first()).n;
  if (n >= +(env.UPLOADS_PER_DAY || 60)) throw new HttpError(429, "That's a lot of uploads for one day. Try again tomorrow.");
  const form = await req.formData().catch(() => null), f = form && form.get("file");
  if (!f || typeof f === "string") throw new HttpError(400, "No file.");
  const max = TYPES[f.type];
  if (!max) throw new HttpError(400, "Pictures (JPEG, PNG, WebP, GIF) and videos (MP4, WebM) only.");
  if (f.size > max) throw new HttpError(400, `That file is too big (max ${max / 1e6} MB).`);
  const key = randomId(12) + "." + f.type.split("/")[1];
  const buf = await f.arrayBuffer();
  if (env.BUCKET) await env.BUCKET.put(key, buf, {httpMetadata: {contentType: f.type}});
  else if (env.MEDIA) await env.MEDIA.put(key, buf, {metadata: {type: f.type}});
  else throw new HttpError(500, "No storage for uploads is set up.");
  await env.DB.prepare("INSERT INTO media (key, account, type, size, created_at) VALUES (?, ?, ?, ?, ?)").bind(key, a.id, f.type, f.size, Date.now()).run();
  return json({key, type: f.type, url: "/api/media/" + key});
}
export async function media(req, env, key) {
  if (!/^[0-9a-f]{24}\.(jpeg|png|webp|gif|mp4|webm)$/.test(key)) throw new HttpError(404, "Not found");
  let data, type;
  if (env.BUCKET) { const o = await env.BUCKET.get(key); if (o) { data = o.body; type = o.httpMetadata?.contentType; } }
  else if (env.MEDIA) { const o = await env.MEDIA.getWithMetadata(key, "stream"); if (o.value) { data = o.value; type = o.metadata?.type; } }
  if (!data) throw new HttpError(404, "Not found");
  return new Response(data, {headers: {"content-type": type || "application/octet-stream", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff"}});
}

/* ---------------- posts ---------------- */
async function makeTicker(env, title) {
  const words = title.toUpperCase().replace(/[^A-Z ]/g, "").split(/\s+/).filter(Boolean);
  let base = (words.length > 1 ? words.map(w => w.slice(0, words.length > 2 ? 2 : 3)).join("") : (words[0] || "TANK")).slice(0, 6) || "TANK";
  let t = base;
  for (let i = 2; await env.DB.prepare("SELECT 1 FROM posts WHERE ticker = ?").bind(t).first(); i++) t = base.slice(0, 5) + i;
  return t;
}
export async function createPost(req, env) {
  const a = await account(req, env), b = await body(req);
  const young = Date.now() - a.created_at < 7 * 864e5;
  const today = (await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE account = ? AND created_at > ?").bind(a.id, Date.now() - 864e5).first()).n;
  if (today >= (young ? 3 : 10)) throw new HttpError(429, young ? "New accounts can post 3 times a day for their first week." : "That's 10 posts today. Come back tomorrow.");
  const title = cleanText(env, b.title, 40, "The product name", 2);
  const pitch = cleanText(env, b.pitch, 120, "The pitch", 3);
  const kind = KINDS.includes(b.kind) ? b.kind : "joke";
  let link = null;
  if (b.link) { link = String(b.link).trim(); if (!/^https:\/\/[^\s]{4,300}$/.test(link)) throw new HttpError(400, "The link has to start with https://"); }
  if (kind === "real" && !link) throw new HttpError(400, "Real products need a link to where they're sold.");
  const price = b.price == null || b.price === "" ? null : Number(b.price);
  if (price != null && !(price > 0 && price < 1e7)) throw new HttpError(400, "That price doesn't look right.");
  const adult = b.adult ? 1 : 0;
  if (adult && !a.adult) throw new HttpError(403, "Only 18+ accounts can post to the 18+ boards.");
  if (!Array.isArray(b.slides) || b.slides.length < 1 || b.slides.length > 10) throw new HttpError(400, "A post has 1 to 10 slides.");
  const keys = new Set();
  const slides = b.slides.map((s, i) => {
    const m = (Array.isArray(s.m) ? s.m : []).slice(0, 1).map(x => ({k: String(x.k || ""), v: x.v ? 1 : 0}));
    m.forEach(x => keys.add(x.k));
    return {t: TEMPLATES.includes(s.t) ? s.t : "free", h: cleanText(env, s.h, 60, `Slide ${i + 1}'s heading`), x: cleanText(env, s.x, 400, `Slide ${i + 1}'s text`), m, ai: s.ai ? 1 : 0};
  });
  if (!slides.some(s => s.h || s.x || s.m.length)) throw new HttpError(400, "Your slides are empty.");
  await filter(env, [title, pitch, ...slides.flatMap(s => [s.h, s.x])].filter(Boolean).join("\n"), adult, true);
  for (const k of keys) {
    const r = await env.DB.prepare("SELECT account FROM media WHERE key = ?").bind(k).first();
    if (!r || r.account !== a.id) throw new HttpError(400, "Upload the pictures again: one of them wasn't found.");
  }
  const id = randomId(8), now = Date.now(), ticker = await makeTicker(env, title);
  await env.DB.prepare(`INSERT INTO posts (id, account, created_at, week, title, pitch, kind, link, price, adult, slides, ticker, last_active, price_now, price_prev)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 10, 10)`).bind(id, a.id, now, weekNum(now), title, pitch, kind, link, price, adult, JSON.stringify(slides), ticker, now).run();
  await foundShares(env, a.id, id);
  return json({id, ticker});
}
export async function deletePost(req, env, id) {
  const a = await account(req, env), p = await env.DB.prepare("SELECT account FROM posts WHERE id = ?").bind(id).first();
  if (!p) throw new HttpError(404, "Not found");
  if (p.account !== a.id && !isAdmin(a)) throw new HttpError(403, "Not your post.");
  await env.DB.prepare("UPDATE posts SET status = 'removed' WHERE id = ?").bind(id).run();
  return json({ok: true});
}

/* A post as a card in the feed, or in full. */
function card(p, extra = {}) {
  const slides = JSON.parse(p.slides);
  const cover = slides.flatMap(s => s.m)[0] || null;
  return {id: p.id, title: p.title, pitch: p.pitch, kind: p.kind, link: p.link, price: p.price, adult: !!p.adult, ticker: p.ticker,
    created_at: p.created_at, upvotes: p.upvotes, comments: p.comments, reactions: JSON.parse(p.reactions), coins: p.coins_in,
    stock: {price: p.price_now, prev: p.price_prev, listed: !!p.listed, ipo: Date.now() - p.created_at < IPO_MS},
    cover, slideCount: slides.length,
    author: {username: p.username, display: p.display, avatar: p.avatar}, status: p.status, ...extra};
}
const POST_COLS = "p.*, a.username, a.display, a.avatar";
async function sparks(env, ids) {
  if (!ids.length) return {};
  const since = Date.now() - 864e5;
  const {results} = await env.DB.prepare(`SELECT post, price FROM prices WHERE at > ? AND post IN (${ids.map(() => "?").join(",")}) ORDER BY at`).bind(since, ...ids).all();
  const out = {};
  for (const r of results) (out[r.post] = out[r.post] || []).push(Math.round(r.price * 100) / 100);
  return out;
}
async function mine(env, a, ids) {
  if (!a || !ids.length) return {votes: new Set(), reacts: {}};
  const q = ids.map(() => "?").join(",");
  const v = await env.DB.prepare(`SELECT post FROM votes WHERE account = ? AND post IN (${q})`).bind(a.id, ...ids).all();
  const r = await env.DB.prepare(`SELECT post, emoji FROM reacts WHERE account = ? AND post IN (${q})`).bind(a.id, ...ids).all();
  return {votes: new Set(v.results.map(x => x.post)), reacts: Object.fromEntries(r.results.map(x => [x.post, x.emoji]))};
}
const hot = (p, now) => (p.upvotes + p.comments * .5 + Object.values(JSON.parse(p.reactions)).reduce((a, b) => a + b, 0) * .5 + p.coins_in / 50 + 1) / Math.pow((now - p.created_at) / 36e5 + 2, 1.5);

export async function feed(req, env) {
  const url = new URL(req.url), sort = url.searchParams.get("sort") || "daily", {a, adult} = await viewer(req, env), now = Date.now();
  let rows;
  if (sort === "daily") {
    rows = (await env.DB.prepare(`SELECT ${POST_COLS} FROM posts p JOIN accounts a ON a.id = p.account WHERE p.adult = ? AND p.status = 'live' AND p.created_at > ? LIMIT 500`).bind(adult, now - 864e5).all()).results;
    rows.sort((x, y) => hot(y, now) - hot(x, now));
  } else if (sort === "weekly") {
    const wk = url.searchParams.has("week") ? +url.searchParams.get("week") : weekNum(now);
    rows = (await env.DB.prepare(`SELECT ${POST_COLS} FROM posts p JOIN accounts a ON a.id = p.account WHERE p.adult = ? AND p.status = 'live' AND p.week = ? ORDER BY (p.upvotes + p.coins_in / 50.0) DESC LIMIT 100`).bind(adult, wk).all()).results;
  } else if (sort === "market") {
    rows = (await env.DB.prepare(`SELECT ${POST_COLS} FROM posts p JOIN accounts a ON a.id = p.account WHERE p.adult = ? AND p.status = 'live' AND p.listed = 1 ORDER BY p.price_now DESC LIMIT 100`).bind(adult).all()).results;
  } else {
    const before = +url.searchParams.get("before") || now + 1;
    rows = (await env.DB.prepare(`SELECT ${POST_COLS} FROM posts p JOIN accounts a ON a.id = p.account WHERE p.adult = ? AND p.status = 'live' AND p.created_at < ? ORDER BY p.created_at DESC LIMIT 30`).bind(adult, before).all()).results;
  }
  rows = rows.slice(0, 60);
  const ids = rows.map(r => r.id), sp = await sparks(env, ids), my = await mine(env, a, ids);
  return json({sort, week: weekNum(now), adult: !!adult, posts: rows.map(p => card(p, {spark: sp[p.id] || [], voted: my.votes.has(p.id), reacted: my.reacts[p.id] || null}))});
}
async function getPost(env, id, adult, a) {
  const p = await env.DB.prepare(`SELECT ${POST_COLS} FROM posts p JOIN accounts a ON a.id = p.account WHERE p.id = ?`).bind(id).first();
  if (!p || (p.status !== "live" && !(a && (a.id === p.account || isAdmin(a))))) throw new HttpError(404, "This post isn't here any more.");
  if (p.adult && !adult) throw new HttpError(403, "This post is on the 18+ boards.");
  return p;
}
export async function post(req, env, id) {
  const {a, adult} = await viewer(req, env), p = await getPost(env, id, adult, a);
  const {results: cs} = await env.DB.prepare(`SELECT c.*, a.username, a.display, a.avatar FROM comments c JOIN accounts a ON a.id = c.account WHERE c.post = ? AND c.status = 'live' ORDER BY c.pinned DESC, c.upvotes DESC, c.created_at LIMIT 300`).bind(id).all();
  let myCv = new Set();
  if (a && cs.length) myCv = new Set((await env.DB.prepare(`SELECT comment FROM comment_votes WHERE account = ? AND comment IN (${cs.map(() => "?").join(",")})`).bind(a.id, ...cs.map(c => c.id)).all()).results.map(r => r.comment));
  const {results: hist} = await env.DB.prepare("SELECT at, price FROM prices WHERE post = ? AND at > ? ORDER BY at").bind(id, Date.now() - 14 * 864e5).all();
  const my = await mine(env, a, [id]);
  return json({post: card(p, {slides: JSON.parse(p.slides), voted: my.votes.has(id), reacted: my.reacts[id] || null, mine: !!(a && a.id === p.account), history: hist}),
    comments: cs.map(c => ({id: c.id, parent: c.parent, text: c.text, created_at: c.created_at, upvotes: c.upvotes, pinned: !!c.pinned, voted: myCv.has(c.id), mine: !!(a && a.id === c.account),
      author: {username: c.username, display: c.display, avatar: c.avatar}}))});
}

/* ---------------- engagement ---------------- */
async function livePost(env, id, a) {
  const p = await env.DB.prepare("SELECT id, account, adult, status FROM posts WHERE id = ?").bind(id).first();
  if (!p || p.status !== "live") throw new HttpError(404, "This post isn't here any more.");
  if (p.adult && !a.adult) throw new HttpError(403, "This post is on the 18+ boards.");
  return p;
}
export async function vote(req, env, id) {
  const a = await account(req, env), p = await livePost(env, id, a), b = await body(req).catch(() => ({}));
  const on = b.on !== false;
  if (on) {
    const r = await env.DB.prepare("INSERT OR IGNORE INTO votes (post, account) VALUES (?, ?)").bind(id, a.id).run();
    if (r.meta.changes) { await env.DB.prepare("UPDATE posts SET upvotes = upvotes + 1 WHERE id = ?").bind(id).run(); if (p.account !== a.id) await addEvent(env, id, "vote", 1); }
  } else {
    const r = await env.DB.prepare("DELETE FROM votes WHERE post = ? AND account = ?").bind(id, a.id).run();
    if (r.meta.changes) await env.DB.prepare("UPDATE posts SET upvotes = upvotes - 1 WHERE id = ?").bind(id).run();
  }
  const {upvotes} = await env.DB.prepare("SELECT upvotes FROM posts WHERE id = ?").bind(id).first();
  return json({voted: on, upvotes});
}
export async function react(req, env, id) {
  const a = await account(req, env), p = await livePost(env, id, a), b = await body(req);
  const emoji = b.emoji == null ? null : String(b.emoji);
  if (emoji && !REACTIONS.includes(emoji)) throw new HttpError(400, "Unknown reaction.");
  const old = await env.DB.prepare("SELECT emoji FROM reacts WHERE post = ? AND account = ?").bind(id, a.id).first();
  const row = await env.DB.prepare("SELECT reactions FROM posts WHERE id = ?").bind(id).first(), counts = JSON.parse(row.reactions);
  if (old) counts[old.emoji] = Math.max(0, (counts[old.emoji] || 1) - 1);
  if (emoji) counts[emoji] = (counts[emoji] || 0) + 1;
  for (const k of Object.keys(counts)) if (!counts[k]) delete counts[k];
  if (emoji) await env.DB.prepare("INSERT INTO reacts (post, account, emoji) VALUES (?, ?, ?) ON CONFLICT (post, account) DO UPDATE SET emoji = excluded.emoji").bind(id, a.id, emoji).run();
  else await env.DB.prepare("DELETE FROM reacts WHERE post = ? AND account = ?").bind(id, a.id).run();
  await env.DB.prepare("UPDATE posts SET reactions = ? WHERE id = ?").bind(JSON.stringify(counts), id).run();
  if (emoji && !old && p.account !== a.id) await addEvent(env, id, "react", 1);
  return json({reacted: emoji, reactions: counts});
}
export async function comment(req, env, id) {
  const a = await account(req, env), p = await livePost(env, id, a), b = await body(req);
  const text = cleanText(env, b.text, 500, "Your comment", 1);
  await filter(env, text, p.adult, false);
  let parent = null;
  if (b.parent) {
    const c = await env.DB.prepare("SELECT id, parent FROM comments WHERE id = ? AND post = ?").bind(String(b.parent), id).first();
    if (!c) throw new HttpError(400, "That comment isn't here any more.");
    parent = c.parent || c.id;   // one level deep: replies to replies join the same thread
  }
  const recent = (await env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE account = ? AND created_at > ?").bind(a.id, Date.now() - 6e4).first()).n;
  if (recent >= 5) throw new HttpError(429, "Slow down a little.");
  const cid = randomId(8), now = Date.now();
  await env.DB.prepare("INSERT INTO comments (id, post, account, parent, text, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(cid, id, a.id, parent, text, now).run();
  await env.DB.prepare("UPDATE posts SET comments = comments + 1 WHERE id = ?").bind(id).run();
  if (p.account !== a.id) await addEvent(env, id, "comment", 2);
  return json({comment: {id: cid, parent, text, created_at: now, upvotes: 0, pinned: false, voted: false, mine: true, author: {username: a.username, display: a.display, avatar: a.avatar}}});
}
export async function commentAction(req, env, cid, action) {
  const a = await account(req, env);
  const c = await env.DB.prepare("SELECT c.*, p.account AS owner FROM comments c JOIN posts p ON p.id = c.post WHERE c.id = ?").bind(cid).first();
  if (!c || c.status !== "live") throw new HttpError(404, "That comment isn't here any more.");
  if (action === "vote") {
    const b = await body(req).catch(() => ({})), on = b.on !== false;
    const r = on ? await env.DB.prepare("INSERT OR IGNORE INTO comment_votes (comment, account) VALUES (?, ?)").bind(cid, a.id).run()
                 : await env.DB.prepare("DELETE FROM comment_votes WHERE comment = ? AND account = ?").bind(cid, a.id).run();
    if (r.meta.changes) await env.DB.prepare(`UPDATE comments SET upvotes = upvotes ${on ? "+" : "-"} 1 WHERE id = ?`).bind(cid).run();
    return json({voted: on, upvotes: (await env.DB.prepare("SELECT upvotes FROM comments WHERE id = ?").bind(cid).first()).upvotes});
  }
  if (action === "pin") {
    if (c.owner !== a.id) throw new HttpError(403, "Only the poster can pin.");
    await env.DB.prepare("UPDATE comments SET pinned = 0 WHERE post = ?").bind(c.post).run();
    if (!c.pinned) await env.DB.prepare("UPDATE comments SET pinned = 1 WHERE id = ?").bind(cid).run();
    return json({pinned: !c.pinned});
  }
  if (action === "delete") {
    if (c.account !== a.id && !isAdmin(a)) throw new HttpError(403, "Not your comment.");
    await env.DB.prepare("UPDATE comments SET status = 'removed' WHERE id = ?").bind(cid).run();
    await env.DB.prepare("UPDATE posts SET comments = comments - 1 WHERE id = ?").bind(c.post).run();
    return json({ok: true});
  }
  throw new HttpError(404, "Not found");
}

/* ---------------- reports and review ---------------- */
export async function report(req, env) {
  const a = await account(req, env), b = await body(req);
  const kind = b.kind === "comment" ? "comment" : "post", id = String(b.id || "");
  const table = kind === "post" ? "posts" : "comments";
  if (!(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).bind(id).first())) throw new HttpError(404, "Not found");
  const r = await env.DB.prepare("INSERT OR IGNORE INTO reports (kind, target, account, reason, at) VALUES (?, ?, ?, ?, ?)").bind(kind, id, a.id, String(b.reason || "").slice(0, 200), Date.now()).run();
  if (r.meta.changes) {
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE kind = ? AND target = ?").bind(kind, id).first()).n;
    if (kind === "post") await env.DB.prepare("UPDATE posts SET reports = ? WHERE id = ?").bind(n, id).run();
    if (n >= +(env.REPORTS_TO_HIDE || 3)) await env.DB.prepare(`UPDATE ${table} SET status = 'hidden' WHERE id = ? AND status = 'live'`).bind(id).run();
  }
  return json({ok: true});
}
export async function adminQueue(req, env) {
  const a = await account(req, env); if (!isAdmin(a)) throw new HttpError(403, "Admins only.");
  const posts = (await env.DB.prepare(`SELECT ${POST_COLS} FROM posts p JOIN accounts a ON a.id = p.account WHERE p.status = 'hidden' OR p.reports > 0 ORDER BY p.reports DESC LIMIT 100`).all()).results;
  const comments = (await env.DB.prepare(`SELECT c.*, a.username FROM comments c JOIN accounts a ON a.id = c.account WHERE c.status = 'hidden' OR c.id IN (SELECT target FROM reports WHERE kind = 'comment') LIMIT 100`).all()).results;
  return json({posts: posts.map(p => card(p, {reports: p.reports})), comments});
}
export async function adminAction(req, env, kind, id) {
  const a = await account(req, env); if (!isAdmin(a)) throw new HttpError(403, "Admins only.");
  const b = await body(req), action = b.action;
  if (kind === "account") {
    if (action !== "ban" && action !== "unban") throw new HttpError(400, "ban or unban");
    await env.DB.prepare("UPDATE accounts SET role = ? WHERE username = ? AND role != 'admin'").bind(action === "ban" ? "banned" : "user", id).run();
    if (action === "ban") await env.DB.prepare("DELETE FROM sessions WHERE account = (SELECT id FROM accounts WHERE username = ?)").bind(id).run();
    return json({ok: true});
  }
  const table = kind === "comment" ? "comments" : "posts";
  const status = {restore: "live", remove: "removed", hide: "hidden"}[action];
  if (!status) throw new HttpError(400, "restore, hide or remove");
  await env.DB.prepare(`UPDATE ${table} SET status = ? WHERE id = ?`).bind(status, id).run();
  if (action === "restore") await env.DB.prepare(`DELETE FROM reports WHERE kind = ? AND target = ?`).bind(kind === "comment" ? "comment" : "post", id).run();
  if (action === "restore" && table === "posts") await env.DB.prepare("UPDATE posts SET reports = 0 WHERE id = ?").bind(id).run();
  return json({ok: true});
}

/* ---------------- profiles ---------------- */
export async function user(req, env, username) {
  const {a: me, adult} = await viewer(req, env);
  const u = await profile(req, env, username);
  const {results} = await env.DB.prepare(`SELECT ${POST_COLS} FROM posts p JOIN accounts a ON a.id = p.account WHERE p.account = ? AND p.status = 'live' AND p.adult <= ? ORDER BY p.created_at DESC LIMIT 60`).bind(u.id, adult).all();
  const stats = u.player ? await env.DB.prepare("SELECT COUNT(*) AS played, MAX(total) AS best, AVG(total) AS avg FROM results WHERE player = ?").bind(u.player).first() : null;
  return json({user: publicAccount(u), posts: results.map(p => card(p)), daily: stats && stats.played ? {played: stats.played, best: stats.best, average: Math.round(stats.avg)} : null, me: !!(me && me.id === u.id)});
}
