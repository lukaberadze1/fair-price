/* Fair Price API: a Cloudflare Worker with a D1 database.
   The answers live only here. A player gets a product's answer after they've answered it,
   and each player gets one attempt per day, stored on the server.

   GET  /api/today        today's products without answers, plus this player's progress (header X-Player)
   POST /api/player       a new player id (limited per IP per day)
   POST /api/call         {day, idx, call}   real or fake; starts that product's price timer
   POST /api/answer       {day, idx, guess}  the price; returns the reveal for that product only
   GET  /api/day/:n       a past day with every answer, for practice (only once that day is over)
*/
import { dayNum, dayDate, dayProducts, LASTDAY, publicProduct, reveal, score, beat, cents, LIMIT, GRACE, PER_DAY, MAXCALL, MAXPRICE } from "./game.js";

const ID = /^[0-9a-f]{32}$/;

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, {status: 204, headers: cors});
    try {
      const res = await route(req, env);
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      return res;
    } catch (e) {
      if (e instanceof HttpError) return json({error: e.message}, e.status, cors);
      console.error(e);
      return json({error: "Server error"}, 500, cors);
    }
  },
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {status, headers: {"content-type": "application/json", "cache-control": "no-store", ...headers}});

function corsHeaders(req, env) {
  const origin = req.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return ok ? {"access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-player", "access-control-max-age": "86400", "vary": "origin"} : {"vary": "origin"};
}

async function route(req, env) {
  const url = new URL(req.url), path = url.pathname, m = req.method;
  if (m === "GET" && path === "/api/today") return today(req, env);
  if (m === "POST" && path === "/api/player") return newPlayer(req, env);
  if (m === "POST" && path === "/api/call") return call(req, env);
  if (m === "POST" && path === "/api/answer") return answer(req, env);
  const d = path.match(/^\/api\/day\/(\d{1,6})$/);
  if (m === "GET" && d) return pastDay(+d[1]);
  throw new HttpError(404, "Not found");
}

/* ---------------- players ---------------- */
async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function randomId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function player(req, env, required = true) {
  const id = req.headers.get("x-player") || "";
  if (ID.test(id) && await env.DB.prepare("SELECT 1 FROM players WHERE id = ?").bind(id).first()) return id;
  if (required) throw new HttpError(401, "Unknown player");
  return null;
}
/* Clearing the browser makes a new player, so new ids are capped per IP per day.
   The IP is stored only as a salted hash that changes every day. */
async function newPlayer(req, env) {
  const day = dayNum(), ip = req.headers.get("cf-connecting-ip") || "local";
  const ipHash = await sha(`${env.IP_SALT || "dev"}|${day}|${ip}`);
  const limit = +(env.NEW_PLAYERS_PER_IP_PER_DAY || 5);
  const {n} = await env.DB.prepare("SELECT COUNT(*) AS n FROM players WHERE ip_hash = ? AND day = ?").bind(ipHash, day).first();
  if (n >= limit) throw new HttpError(429, "Too many new players from this network today. Try again tomorrow.");
  const id = randomId();
  await env.DB.prepare("INSERT INTO players (id, created_at, day, ip_hash) VALUES (?, ?, ?, ?)").bind(id, Date.now(), day, ipHash).run();
  return json({player: id});
}

/* ---------------- today ---------------- */
async function rows(env, id, day) {
  const {results} = await env.DB.prepare("SELECT idx, call, started_at, guess, pts_call, pts_price, answered_at FROM plays WHERE player = ? AND day = ? ORDER BY idx").bind(id, day).all();
  return results;
}
function progress(day, rs) {
  const prods = dayProducts(day), byIdx = new Map(rs.map(r => [r.idx, r]));
  const steps = prods.map((p, k) => {
    const r = byIdx.get(k);
    if (!r) return null;
    const s = {call: !!r.call, startedAt: r.started_at};
    if (r.answered_at != null) Object.assign(s, {guess: r.guess, pts: {call: r.pts_call, price: r.pts_price, total: r.pts_call + r.pts_price, timeUp: r.guess == null}, reveal: reveal(p)});
    return s;
  });
  const done = steps.every(s => s && s.reveal);
  let result = null;
  if (done) {
    const total = steps.reduce((a, s) => a + s.pts.total, 0);
    result = {calls: steps.map(s => s.call), guesses: steps.map(s => s.guess), pts: steps.map(s => s.pts), total, beat: beat(steps.map(s => s.reveal), total)};
  }
  return {steps, result};
}
async function today(req, env) {
  const day = dayNum(), id = await player(req, env, false);
  const prods = dayProducts(day);
  const body = {day, date: dayDate(day), now: Date.now(), limit: LIMIT, maxCall: MAXCALL, maxPrice: MAXPRICE, lastDay: LASTDAY, products: prods && prods.map(publicProduct), player: id};
  if (id && prods) Object.assign(body, progress(day, await rows(env, id, day)));
  return json(body);
}

/* ---------------- playing ---------------- */
async function body(req) {
  try { return await req.json(); } catch { throw new HttpError(400, "Bad JSON"); }
}
function checkStep(b) {
  const day = dayNum();
  if (b.day !== day) throw new HttpError(409, "That day is over. Reload for today's products.");
  if (!dayProducts(day)) throw new HttpError(409, "No products today: we're restocking");
  if (!Number.isInteger(b.idx) || b.idx < 0 || b.idx >= PER_DAY) throw new HttpError(400, "Bad product number");
  return day;
}
async function call(req, env) {
  const id = await player(req, env), b = await body(req), day = checkStep(b);
  if (typeof b.call !== "boolean") throw new HttpError(400, "call must be true or false");
  const rs = await rows(env, id, day);
  if (rs.some(r => r.answered_at == null && r.idx !== b.idx)) throw new HttpError(409, "Finish the product you started first");
  if (rs.length !== b.idx && !rs.some(r => r.idx === b.idx)) throw new HttpError(409, "Products go in order");
  const now = Date.now();
  // INSERT OR IGNORE: a call can be made once; a second try (or a race) keeps the first.
  await env.DB.prepare("INSERT OR IGNORE INTO plays (player, day, idx, call, started_at) VALUES (?, ?, ?, ?, ?)").bind(id, day, b.idx, b.call ? 1 : 0, now).run();
  const r = await env.DB.prepare("SELECT call, started_at FROM plays WHERE player = ? AND day = ? AND idx = ?").bind(id, day, b.idx).first();
  return json({call: !!r.call, startedAt: r.started_at, now});
}
async function answer(req, env) {
  const id = await player(req, env), b = await body(req), day = checkStep(b);
  const r = await env.DB.prepare("SELECT call, started_at, answered_at FROM plays WHERE player = ? AND day = ? AND idx = ?").bind(id, day, b.idx).first();
  if (!r) throw new HttpError(409, "Call it real or fake first");
  if (r.answered_at != null) throw new HttpError(409, "Already answered");
  const now = Date.now();
  let guess = typeof b.guess === "number" && isFinite(b.guess) && b.guess > 0 && b.guess < 1e6 ? cents(b.guess) : null;
  if (now - r.started_at > (LIMIT + GRACE) * 1000) guess = null;   // the timer ran out on the server's clock
  const p = dayProducts(day)[b.idx], s = score(p, !!r.call, guess);
  // Only the first answer counts, even if two arrive at once.
  const u = await env.DB.prepare("UPDATE plays SET guess = ?, pts_call = ?, pts_price = ?, answered_at = ? WHERE player = ? AND day = ? AND idx = ? AND answered_at IS NULL")
    .bind(guess, s.call, s.price, now, id, day, b.idx).run();
  if (!u.meta.changes) throw new HttpError(409, "Already answered");
  const out = {guess, pts: s, reveal: reveal(p)};
  if (b.idx === PER_DAY - 1) out.result = progress(day, await rows(env, id, day)).result;
  return json(out);
}

/* ---------------- past days (practice) ---------------- */
function pastDay(n) {
  if (n < 1 || n >= dayNum() || n > LASTDAY) throw new HttpError(403, "That day isn't over yet");
  return new Response(JSON.stringify({day: n, date: dayDate(n), limit: LIMIT, maxCall: MAXCALL, maxPrice: MAXPRICE, reveals: dayProducts(n).map(reveal)}),
    {headers: {"content-type": "application/json", "cache-control": "public, max-age=3600"}});
}
