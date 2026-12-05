/* The daily game: today's products, one attempt per player per day, reveals, results, streaks and stats. */
import { dayNum, dayDate, dayEnds, dayProducts, LASTDAY, publicProduct, reveal, score, crowd, botTotals, botWeight, percentile,
  streak, stats, isBig, cents, LIMIT, GRACE, MIN_MS, PER_DAY, MAXPRICE, CALL, BIG_X, MAX_DAY } from "./game.js";
import { HttpError, json, body, sha, randomId, ip, cached } from "./util.js";

const ID = /^[0-9a-f]{32}$/;
const RULES = {limit: LIMIT, maxPrice: MAXPRICE, call: CALL, bigX: BIG_X, perDay: PER_DAY, maxDay: MAX_DAY};

/* ---------------- players ---------------- */
export async function player(req, env, required = true) {
  const id = req.headers.get("x-player") || "";
  if (ID.test(id) && await env.DB.prepare("SELECT 1 FROM players WHERE id = ?").bind(id).first()) return id;
  if (required) throw new HttpError(401, "Unknown player");
  return null;
}
/* Clearing the browser makes a new player, so new ids are capped per IP per day.
   The IP is stored only as a salted hash that changes every day. */
export async function newPlayer(req, env) {
  const day = dayNum();
  const ipHash = await sha(`${env.IP_SALT || "dev"}|${day}|${ip(req)}`);
  const cap = +(env.NEW_PLAYERS_PER_IP_PER_DAY || 5);
  const {n} = await env.DB.prepare("SELECT COUNT(*) AS n FROM players WHERE ip_hash = ? AND day = ?").bind(ipHash, day).first();
  if (n >= cap) throw new HttpError(429, "Too many new players from this network today. Try again tomorrow.");
  const id = randomId();
  await env.DB.prepare("INSERT INTO players (id, created_at, day, ip_hash) VALUES (?, ?, ?, ?)").bind(id, Date.now(), day, ipHash).run();
  return json({player: id});
}

/* ---------------- the crowd, from the database ---------------- */
async function realGuesses(env, day, idx, except = null) {
  const {results} = await env.DB.prepare("SELECT player, guess, call FROM plays WHERE day = ? AND idx = ? AND valid = 1 AND guess IS NOT NULL AND answered_at IS NOT NULL").bind(day, idx).all();
  return results.filter(r => r.player !== except).map(r => ({g: r.guess, call: !!r.call}));
}
/* Today's crowd moves, so it's cached for 20 seconds; a finished day never changes, so for an hour. */
async function crowdFor(env, day, idx) {
  const p = dayProducts(day)[idx];
  const real = await cached(`crowd:${day}:${idx}`, day < dayNum() ? 3600 : 20, () => realGuesses(env, day, idx));
  return crowd(p, real);
}
async function dayCrowds(env, day) { return Promise.all(dayProducts(day).map((_, k) => crowdFor(env, day, k))); }
const targetOf = (p, C) => p.real ? p.price : C.cp.price;

async function beatFor(env, day, total) {
  const {totals, targets} = await cached(`totals:${day}`, day < dayNum() ? 3600 : 20, async () => {
    const {results} = await env.DB.prepare("SELECT total FROM results WHERE day = ?").bind(day).all();
    const Cs = await dayCrowds(env, day);
    return {totals: results.map(r => r.total), targets: dayProducts(day).map((p, k) => targetOf(p, Cs[k]))};
  });
  const w = botWeight(totals.length);
  return {beat: percentile(total, totals, w > 0 ? botTotals(day, targets) : [], w), players: totals.length};
}

/* ---------------- today ---------------- */
async function rows(env, id, day) {
  const {results} = await env.DB.prepare("SELECT idx, call, sure, started_at, guess, target, pts_call, pts_price, answered_at FROM plays WHERE player = ? AND day = ? ORDER BY idx").bind(id, day).all();
  return results;
}
async function progress(env, day, rs) {
  const prods = dayProducts(day), byIdx = new Map(rs.map(r => [r.idx, r]));
  const answered = rs.filter(r => r.answered_at != null);
  const Cs = await Promise.all(prods.map((_, k) => byIdx.get(k)?.answered_at != null ? crowdFor(env, day, k) : null));
  const steps = prods.map((p, k) => {
    const r = byIdx.get(k);
    if (!r) return null;
    const s = {startedAt: r.started_at, priced: r.pts_price != null};
    if (s.priced) s.guess = r.guess;
    if (r.answered_at != null) Object.assign(s, {call: !!r.call, sure: !!r.sure});
    if (r.answered_at != null) Object.assign(s, {guess: r.guess,
      pts: {call: r.pts_call, price: r.pts_price, total: r.pts_call + r.pts_price, timeUp: r.guess == null, big: isBig(k)},
      reveal: reveal(p, k, Cs[k], r.target, {guess: r.guess})});
    return s;
  });
  let result = null;
  if (answered.length === PER_DAY) {
    const total = answered.reduce((a, r) => a + r.pts_call + r.pts_price, 0);
    const reveals = steps.map(s => s.reveal);
    const crazy = reveals.reduce((b, R) => R.fooled > b.fooled ? R : b);
    result = {day, total, max: MAX_DAY, ...(await beatFor(env, day, total)), final: day < dayNum(),
      calls: steps.map(s => s.call), sure: steps.map(s => s.sure), guesses: steps.map(s => s.guess), pts: steps.map(s => s.pts),
      craziest: {id: crazy.id, name: crazy.name, fooled: crazy.fooled, real: crazy.real}};
  }
  return {steps, result};
}
export async function today(req, env) {
  const day = dayNum(), id = await player(req, env, false);
  const prods = dayProducts(day);
  const out = {day, date: dayDate(day), now: Date.now(), ends: dayEnds(day), rules: RULES, lastDay: LASTDAY,
    products: prods && prods.map(publicProduct), player: id};
  if (!prods) out.restocking = true;   // every product has been played: no game until new ones are added
  if (id && prods) {
    Object.assign(out, await progress(env, day, await rows(env, id, day)));
    out.streak = await streakFor(env, id, day);
  }
  return json(out);
}

/* ---------------- playing ---------------- */
function checkStep(b) {
  const day = dayNum();
  if (b.day !== day) throw new HttpError(409, "That day is over. Reload for today's products.");
  if (!dayProducts(day)) throw new HttpError(409, "No products today: we're restocking.");
  if (!Number.isInteger(b.idx) || b.idx < 0 || b.idx >= PER_DAY) throw new HttpError(400, "Bad product number");
  return day;
}
/* Each product: start (the 25-second price timer runs from here), then the price, then real or fake with Sure or Maybe.
   The price comes first so that calling something fake doesn't drag the price guess down (Luka, 5 Dec 2026). */
export async function start(req, env) {
  const id = await player(req, env), b = await body(req), day = checkStep(b);
  const rs = await rows(env, id, day);
  if (rs.some(r => r.answered_at == null && r.idx !== b.idx)) throw new HttpError(409, "Finish the product you started first");
  if (rs.length !== b.idx && !rs.some(r => r.idx === b.idx)) throw new HttpError(409, "Products go in order");
  // INSERT OR IGNORE: the timer starts once; a reload keeps the first start. call/sure are filled in at the call.
  await env.DB.prepare("INSERT OR IGNORE INTO plays (player, day, idx, call, sure, started_at) VALUES (?, ?, ?, 0, 0, ?)").bind(id, day, b.idx, Date.now()).run();
  const r = await env.DB.prepare("SELECT started_at FROM plays WHERE player = ? AND day = ? AND idx = ?").bind(id, day, b.idx).first();
  return json({startedAt: r.started_at, now: Date.now()});
}
export async function answer(req, env) {
  const id = await player(req, env), b = await body(req), day = checkStep(b);
  const r = await env.DB.prepare("SELECT started_at, pts_price FROM plays WHERE player = ? AND day = ? AND idx = ?").bind(id, day, b.idx).first();
  if (!r) throw new HttpError(409, "Start the product first");
  if (r.pts_price != null) throw new HttpError(409, "Already answered");
  const now = Date.now(), p = dayProducts(day)[b.idx];
  let guess = typeof b.guess === "number" && isFinite(b.guess) && b.guess > 0 && b.guess < 1e6 ? cents(b.guess) : null;
  if (now - r.started_at > (LIMIT + GRACE) * 1000) guess = null;   // the timer ran out on the server's clock
  // The crowd as it stands, without this player: early players set the fake price for later ones.
  const C = crowd(p, await realGuesses(env, day, b.idx, id));
  const target = targetOf(p, C);
  const pts = score(p, b.idx, false, false, guess, target).price;
  const ref = p.real ? p.price : p.base;
  const valid = guess && now - r.started_at >= MIN_MS && guess <= ref * 50 && guess >= ref / 50 ? 1 : 0;
  // Only the first price counts, even if two arrive at once.
  const u = await env.DB.prepare("UPDATE plays SET guess = ?, target = ?, pts_price = ?, valid = ? WHERE player = ? AND day = ? AND idx = ? AND pts_price IS NULL")
    .bind(guess, target, pts, valid, id, day, b.idx).run();
  if (!u.meta.changes) throw new HttpError(409, "Already answered");
  return json({guess});   // nothing about the answer yet: that comes after the call
}
export async function call(req, env) {
  const id = await player(req, env), b = await body(req), day = checkStep(b);
  if (typeof b.call !== "boolean") throw new HttpError(400, "call must be true or false");
  if (typeof b.sure !== "boolean") throw new HttpError(400, "sure must be true or false");
  const r = await env.DB.prepare("SELECT guess, target, pts_price, answered_at FROM plays WHERE player = ? AND day = ? AND idx = ?").bind(id, day, b.idx).first();
  if (!r || r.pts_price == null) throw new HttpError(409, "Name the price first");
  if (r.answered_at != null) throw new HttpError(409, "Already answered");
  const now = Date.now(), p = dayProducts(day)[b.idx], guess = r.guess, target = r.target;
  const s = score(p, b.idx, b.call, b.sure, guess, target);
  const u = await env.DB.prepare("UPDATE plays SET call = ?, sure = ?, pts_call = ?, answered_at = ? WHERE player = ? AND day = ? AND idx = ? AND answered_at IS NULL")
    .bind(b.call ? 1 : 0, b.sure ? 1 : 0, s.call, now, id, day, b.idx).run();
  if (!u.meta.changes) throw new HttpError(409, "Already answered");
  const C = crowd(p, await realGuesses(env, day, b.idx, id));
  const out = {call: b.call, sure: b.sure, guess, pts: s, reveal: reveal(p, b.idx, C, target, {guess})};
  if (b.idx === PER_DAY - 1) {
    const rs = await rows(env, id, day);
    if (rs.filter(x => x.answered_at != null).length === PER_DAY) {
      const total = rs.reduce((a, x) => a + x.pts_call + x.pts_price, 0);
      await env.DB.prepare("INSERT OR IGNORE INTO results (player, day, total, finished_at) VALUES (?, ?, ?, ?)").bind(id, day, total, now).run();
      out.result = (await progress(env, day, rs)).result;
      out.streak = await streakFor(env, id, day);
    }
  }
  return json(out);
}

/* ---------------- past days (practice) ---------------- */
export async function pastDay(req, env, n) {
  if (n < 1 || n >= dayNum() || n > LASTDAY) throw new HttpError(403, "That day isn't over yet");
  const prods = dayProducts(n), Cs = await dayCrowds(env, n);
  return new Response(JSON.stringify({day: n, date: dayDate(n), rules: RULES,
    reveals: prods.map((p, k) => reveal(p, k, Cs[k]))}),
    {headers: {"content-type": "application/json", "cache-control": "public, max-age=3600"}});
}

/* ---------------- me: streak, stats, history ---------------- */
async function streakFor(env, id, day) {
  const {results} = await env.DB.prepare("SELECT day FROM results WHERE player = ? ORDER BY day").bind(id).all();
  return streak(results.map(r => r.day), day);
}
export async function me(req, env) {
  const id = await player(req, env), day = dayNum();
  const {results: hist} = await env.DB.prepare("SELECT day, total FROM results WHERE player = ? ORDER BY day").bind(id).all();
  const {results: ps} = await env.DB.prepare("SELECT day, idx, call, sure, guess, target FROM plays WHERE player = ? AND answered_at IS NOT NULL").bind(id).all();
  const rowsWithTruth = ps.map(r => ({...r, real: dayProducts(r.day)[r.idx].real}));
  const st = stats(rowsWithTruth);
  return json({day, streak: streak(hist.map(h => h.day), day), stats: st, history: hist.slice(-60),
    played: hist.length, best: hist.reduce((a, h) => Math.max(a, h.total), 0),
    average: hist.length ? Math.round(hist.reduce((a, h) => a + h.total, 0) / hist.length) : 0, max: MAX_DAY});
}
