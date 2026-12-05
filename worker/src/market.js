/* The Nonsense Tank coin market. Every board post is a stock with a ticker. Its price follows hype
   (upvotes, comments, reactions and coins invested, weighted toward the last hours), ticks every 15 minutes,
   fades when nobody engages, and is delisted after 7 quiet days. Coins are pretend: they can never be bought or cashed out.

   Wallet: 1,000 coins a day (the allowance, gone at midnight UTC if not invested) plus your bank (what you've won, kept).
   Shares: buy a product, sell it later (2% fee, 10 minutes after buying at the earliest).
   IPO drop: a post's first hour trades at a fixed 10 coins, at most 100 coins per player.
   Tank Index: one buy spread over the 10 hottest products.
   Fade (after 7 days): bet a product cools off. Pays coins x (2 - price now / price then), never below 0.
   Tank Bonds (after 14 days): lock bank coins for 7 days for +5%.
   Founder shares: the poster gets 50 shares at 10, locked for 3 days, and can't trade their own product beyond that. */
import { HttpError, json, body, randomId } from "./util.js";
import { account } from "./accounts.js";
import { dayNum } from "./game.js";
import { weekNum, WEEK0 } from "./board.js";

export const ALLOWANCE = 1000, IPO_PRICE = 10, IPO_MS = 36e5, IPO_CAP = 100, FEE = .02, HOLD_MS = 10 * 6e4;
export const FOUNDER_SHARES = 50, FOUNDER_LOCK = 3 * 864e5, PER_POST_DAY = 500, FADE_DAYS = 7, BOND_DAYS = 14, BOND_RATE = .05;
const TICK = 15 * 6e4, HALF_LIFE = 12 * 36e5, QUIET_DAYS = 7;

export async function addEvent(env, post, kind, weight) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO events (post, at, kind, weight) VALUES (?, ?, ?, ?)").bind(post, now, kind, weight),
    env.DB.prepare("UPDATE posts SET last_active = ? WHERE id = ?").bind(now, post),
  ]);
}
export async function foundShares(env, acc, post) {
  const now = Date.now();
  await env.DB.prepare("INSERT INTO holdings (id, account, post, kind, shares, price_in, cost, opened_at, locked_until) VALUES (?, ?, ?, 'founder', ?, ?, 0, ?, ?)")
    .bind(randomId(8), acc, post, FOUNDER_SHARES, IPO_PRICE, now, now + FOUNDER_LOCK).run();
}

/* ---------------- prices ---------------- */
/* The price a product is heading for: 10 coins plus hype, shrinking for each quiet day. */
export function targetPrice(hype, lastActive, now = Date.now()) {
  const quiet = Math.max(0, (now - lastActive) / 864e5 - 1);
  return Math.max(.01, 10 * Math.pow(1 + hype / 5, .9) * Math.pow(.7, quiet));
}
export const fadeValue = (h, price) => Math.max(0, h.shares * (2 - price / h.price_in));
const valueOf = (h, price) => h.kind === "fade" ? fadeValue(h, price) : h.shares * price;
const isIpo = p => Date.now() - p.created_at < IPO_MS;
const tradePrice = p => isIpo(p) ? IPO_PRICE : p.price_now;

/* Every 15 minutes (a Cron Trigger): move prices toward their targets, record them, delist quiet products. */
export async function tick(env, now = Date.now()) {
  const at = Math.floor(now / TICK) * TICK;
  const {results: posts} = await env.DB.prepare("SELECT id, created_at, price_now, last_active FROM posts WHERE listed = 1 AND status != 'removed'").all();
  if (!posts.length) return {ticked: 0};
  const {results: ev} = await env.DB.prepare("SELECT post, at, weight FROM events WHERE at > ?").bind(now - 3 * 864e5).all();
  const hype = {};
  for (const e of ev) hype[e.post] = (hype[e.post] || 0) + e.weight * Math.pow(.5, (now - e.at) / HALF_LIFE);
  const {results: old} = await env.DB.prepare("SELECT post, price FROM prices WHERE at = (SELECT MAX(at) FROM prices WHERE at <= ?)").bind(now - 864e5).all();
  const prev = Object.fromEntries(old.map(r => [r.post, r.price]));
  const stmts = [], delist = [];
  for (const p of posts) {
    const h = hype[p.id] || 0;
    let price = isIpo(p) ? IPO_PRICE : p.price_now + (targetPrice(h, p.last_active, now) - p.price_now) * .5;
    price = Math.round(price * 100) / 100;
    stmts.push(env.DB.prepare("UPDATE posts SET price_now = ?, price_prev = ?, hype = ? WHERE id = ?").bind(price, prev[p.id] ?? p.price_now, Math.round(h * 100) / 100, p.id));
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO prices (post, at, price) VALUES (?, ?, ?)").bind(p.id, at, price));
    if (now - p.last_active > QUIET_DAYS * 864e5 && now - p.created_at > QUIET_DAYS * 864e5) delist.push({id: p.id, price});
  }
  for (let i = 0; i < stmts.length; i += 80) await env.DB.batch(stmts.slice(i, i + 80));
  for (const d of delist) await delistPost(env, d.id, d.price);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM events WHERE at < ?").bind(now - 8 * 864e5),
    env.DB.prepare("DELETE FROM prices WHERE at < ?").bind(now - 30 * 864e5),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
  ]);
  return {ticked: posts.length, delisted: delist.length};
}
/* Delisting pays every holder at the last price. */
async function delistPost(env, post, price) {
  const {results} = await env.DB.prepare("SELECT * FROM holdings WHERE post = ? AND closed_at IS NULL").bind(post).all();
  const now = Date.now(), stmts = [env.DB.prepare("UPDATE posts SET listed = 0 WHERE id = ?").bind(post)];
  for (const h of results) {
    const paid = Math.round(valueOf(h, price) * 100) / 100;
    stmts.push(env.DB.prepare("UPDATE holdings SET closed_at = ?, paid = ? WHERE id = ?").bind(now, paid, h.id));
    stmts.push(env.DB.prepare("UPDATE wallets SET bank = bank + ? WHERE account = ?").bind(paid, h.account));
  }
  await env.DB.batch(stmts);
}

/* ---------------- wallets ---------------- */
async function wallet(env, a) {
  const day = dayNum(), wk = weekNum();
  let w = await env.DB.prepare("SELECT * FROM wallets WHERE account = ?").bind(a.id).first();
  if (!w) {
    w = {account: a.id, allowance: ALLOWANCE, allow_day: day, bank: 0, week_start: 0, week: wk};
    await env.DB.prepare("INSERT OR IGNORE INTO wallets (account, allowance, allow_day, bank, week_start, week) VALUES (?, ?, ?, 0, 0, ?)").bind(a.id, ALLOWANCE, day, wk).run();
  }
  if (w.allow_day !== day) {
    w.allowance = ALLOWANCE; w.allow_day = day;
    await env.DB.prepare("UPDATE wallets SET allowance = ?, allow_day = ? WHERE account = ?").bind(ALLOWANCE, day, a.id).run();
  }
  // matured bonds pay out into the bank
  const {results: due} = await env.DB.prepare("SELECT * FROM bonds WHERE account = ? AND paid = 0 AND matures_at <= ?").bind(a.id, Date.now()).all();
  for (const b of due) {
    const r = await env.DB.prepare("UPDATE bonds SET paid = 1 WHERE id = ? AND paid = 0").bind(b.id).run();
    if (r.meta.changes) { const add = Math.round(b.coins * (1 + BOND_RATE) * 100) / 100; await env.DB.prepare("UPDATE wallets SET bank = bank + ? WHERE account = ?").bind(add, a.id).run(); w.bank += add; }
  }
  return w;
}
/* Spend from today's allowance first, then the bank. Conditional updates, so two requests can't spend the same coins. */
async function spend(env, a, coins) {
  const w = await wallet(env, a);
  const fromAllow = Math.min(w.allowance, coins), fromBank = Math.round((coins - fromAllow) * 100) / 100;
  if (fromBank > w.bank + 1e-9) throw new HttpError(400, `Not enough coins: you have ${Math.floor(w.allowance + w.bank)}.`);
  const r = await env.DB.prepare("UPDATE wallets SET allowance = allowance - ?, bank = bank - ? WHERE account = ? AND allowance >= ? AND bank >= ? - 0.000001")
    .bind(fromAllow, fromBank, a.id, fromAllow, fromBank).run();
  if (!r.meta.changes) throw new HttpError(409, "Your wallet changed. Try again.");
}
async function daysPlayed(env, a) {
  const age = Math.floor((Date.now() - a.created_at) / 864e5);
  const played = a.player ? (await env.DB.prepare("SELECT COUNT(*) AS n FROM results WHERE player = ?").bind(a.player).first()).n : 0;
  return Math.max(age, played);
}
async function tradable(env, a, postId) {
  const p = await env.DB.prepare("SELECT id, account, adult, status, listed, created_at, price_now, title, ticker FROM posts WHERE id = ?").bind(postId).first();
  if (!p || p.status !== "live") throw new HttpError(404, "That product isn't here any more.");
  if (!p.listed) throw new HttpError(409, `$${p.ticker} has been delisted.`);
  if (p.adult && !a.adult) throw new HttpError(403, "That product is on the 18+ boards.");
  if (p.account === a.id) throw new HttpError(403, "You can't trade your own product. You already hold its founder shares.");
  return p;
}
const coinsIn = b => { const c = Math.floor(Number(b.coins)); if (!(c >= 1 && c <= 1e6)) throw new HttpError(400, "How many coins?"); return c; };

async function openLong(env, a, p, coins) {
  const price = tradePrice(p), now = Date.now();
  const todayIn = (await env.DB.prepare("SELECT COALESCE(SUM(cost), 0) AS c FROM holdings WHERE account = ? AND post = ? AND opened_at > ? AND kind != 'founder'").bind(a.id, p.id, now - 864e5).first()).c;
  if (isIpo(p) && todayIn + coins > IPO_CAP) throw new HttpError(400, `IPO drop: at most ${IPO_CAP} coins per player in the first hour (${IPO_CAP - todayIn} left).`);
  if (todayIn + coins > PER_POST_DAY) throw new HttpError(400, `At most ${PER_POST_DAY} coins in one product a day (${Math.max(0, PER_POST_DAY - todayIn)} left).`);
  await spend(env, a, coins);
  const id = randomId(8);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO holdings (id, account, post, kind, shares, price_in, cost, opened_at) VALUES (?, ?, ?, 'long', ?, ?, ?, ?)").bind(id, a.id, p.id, coins / price, price, coins, now),
    env.DB.prepare("UPDATE posts SET coins_in = coins_in + ? WHERE id = ?").bind(coins, p.id),
  ]);
  await addEvent(env, p.id, "buy", coins / 100);   // buying moves the price, but much less than real engagement
  return {id, shares: coins / price, price};
}
export async function buy(req, env) {
  const a = await account(req, env), b = await body(req), p = await tradable(env, a, String(b.post || "")), coins = coinsIn(b);
  const r = await openLong(env, a, p, coins);
  return json({ok: true, ...r, wallet: await wallet(env, a)});
}
export async function fade(req, env) {
  const a = await account(req, env), b = await body(req), p = await tradable(env, a, String(b.post || "")), coins = coinsIn(b);
  if (await daysPlayed(env, a) < FADE_DAYS) throw new HttpError(403, `Fade unlocks after ${FADE_DAYS} days.`);
  if (isIpo(p)) throw new HttpError(400, "You can't fade a product in its IPO hour.");
  const todayIn = (await env.DB.prepare("SELECT COALESCE(SUM(cost), 0) AS c FROM holdings WHERE account = ? AND post = ? AND opened_at > ? AND kind = 'fade'").bind(a.id, p.id, Date.now() - 864e5).first()).c;
  if (todayIn + coins > PER_POST_DAY) throw new HttpError(400, `At most ${PER_POST_DAY} coins against one product a day.`);
  await spend(env, a, coins);
  await env.DB.prepare("INSERT INTO holdings (id, account, post, kind, shares, price_in, cost, opened_at) VALUES (?, ?, ?, 'fade', ?, ?, ?, ?)").bind(randomId(8), a.id, p.id, coins, p.price_now, coins, Date.now()).run();
  return json({ok: true, wallet: await wallet(env, a)});
}
export async function sell(req, env) {
  const a = await account(req, env), b = await body(req);
  const h = await env.DB.prepare("SELECT h.*, p.price_now, p.created_at AS post_created, p.listed FROM holdings h JOIN posts p ON p.id = h.post WHERE h.id = ? AND h.account = ?").bind(String(b.holding || ""), a.id).first();
  if (!h || h.closed_at) throw new HttpError(404, "You don't hold that any more.");
  const now = Date.now();
  if (h.locked_until > now) throw new HttpError(403, "Founder shares are locked for their first 3 days.");
  if (now - h.opened_at < HOLD_MS) throw new HttpError(403, `Hold for at least 10 minutes before selling (${Math.ceil((HOLD_MS - (now - h.opened_at)) / 6e4)} to go).`);
  const price = now - h.post_created < IPO_MS ? IPO_PRICE : h.price_now;
  const paid = Math.round(valueOf(h, price) * (1 - FEE) * 100) / 100;
  const r = await env.DB.prepare("UPDATE holdings SET closed_at = ?, paid = ? WHERE id = ? AND closed_at IS NULL").bind(now, paid, h.id).run();
  if (!r.meta.changes) throw new HttpError(409, "Already sold.");
  await env.DB.prepare("UPDATE wallets SET bank = bank + ? WHERE account = ?").bind(paid, a.id).run();
  return json({ok: true, paid, wallet: await wallet(env, a)});
}
export async function index(req, env) {
  const a = await account(req, env), b = await body(req), coins = coinsIn(b);
  if (coins < 10) throw new HttpError(400, "At least 10 coins.");
  const now = Date.now();
  const {results} = await env.DB.prepare("SELECT * FROM posts WHERE listed = 1 AND status = 'live' AND adult <= ? AND account != ? AND created_at < ? ORDER BY hype DESC, price_now DESC LIMIT 10")
    .bind(a.adult ? 1 : 0, a.id, now - IPO_MS).all();
  if (!results.length) throw new HttpError(409, "There aren't enough products on the market yet.");
  const each = Math.floor(coins / results.length);
  const bought = [];
  for (const p of results) { try { bought.push({ticker: p.ticker, ...(await openLong(env, a, p, each))}); } catch (e) { if (!bought.length && e.status === 400 && /Not enough/.test(e.message)) throw e; } }
  return json({ok: true, bought, wallet: await wallet(env, a)});
}
export async function bond(req, env) {
  const a = await account(req, env), b = await body(req), coins = coinsIn(b);
  if (await daysPlayed(env, a) < BOND_DAYS) throw new HttpError(403, `Tank Bonds unlock after ${BOND_DAYS} days.`);
  const w = await wallet(env, a);
  if (coins > w.bank) throw new HttpError(400, "Bonds use banked coins (your winnings), not today's allowance.");
  const r = await env.DB.prepare("UPDATE wallets SET bank = bank - ? WHERE account = ? AND bank >= ?").bind(coins, a.id, coins).run();
  if (!r.meta.changes) throw new HttpError(409, "Your wallet changed. Try again.");
  const now = Date.now();
  await env.DB.prepare("INSERT INTO bonds (id, account, coins, opened_at, matures_at) VALUES (?, ?, ?, ?, ?)").bind(randomId(8), a.id, coins, now, now + 7 * 864e5).run();
  return json({ok: true, wallet: await wallet(env, a)});
}

/* ---------------- portfolio and leaders ---------------- */
export async function portfolio(req, env) {
  const a = await account(req, env), w = await wallet(env, a), now = Date.now();
  const {results: open} = await env.DB.prepare("SELECT h.*, p.title, p.ticker, p.price_now, p.created_at AS post_created, p.listed FROM holdings h JOIN posts p ON p.id = h.post WHERE h.account = ? AND h.closed_at IS NULL ORDER BY h.opened_at DESC").bind(a.id).all();
  const {results: closed} = await env.DB.prepare("SELECT h.*, p.title, p.ticker FROM holdings h JOIN posts p ON p.id = h.post WHERE h.account = ? AND h.closed_at IS NOT NULL ORDER BY h.closed_at DESC LIMIT 30").bind(a.id).all();
  const {results: bonds} = await env.DB.prepare("SELECT * FROM bonds WHERE account = ? AND paid = 0").bind(a.id).all();
  const hold = open.map(h => { const price = now - h.post_created < IPO_MS ? IPO_PRICE : h.price_now, value = valueOf(h, price);
    return {id: h.id, post: h.post, title: h.title, ticker: h.ticker, kind: h.kind, shares: h.shares, price_in: h.price_in, price, cost: h.cost, value: Math.round(value * 100) / 100,
      change: h.kind === "fade" ? null : Math.round((price / h.price_in - 1) * 1000) / 10, opened_at: h.opened_at, sellableAt: Math.max(h.locked_until, h.opened_at + HOLD_MS)}; });
  const holdValue = hold.reduce((s, h) => s + h.value, 0), bondValue = bonds.reduce((s, b) => s + b.coins, 0);
  const days = await daysPlayed(env, a);
  return json({wallet: {allowance: w.allowance, bank: Math.round(w.bank * 100) / 100, holdings: Math.round(holdValue * 100) / 100, bonds: bondValue,
      netWorth: Math.round((w.bank + holdValue + bondValue) * 100) / 100},
    weekProfit: await weekProfit(env, a.id), holdings: hold, closed, bonds,
    unlocks: {fade: days >= FADE_DAYS, bonds: days >= BOND_DAYS, days}, rules: {allowance: ALLOWANCE, fee: FEE, ipoCap: IPO_CAP, perPostDay: PER_POST_DAY}});
}
/* This week's profit: what closed this week minus what it cost, plus open positions' gain. Churning coins earns nothing. */
async function weekProfit(env, acc) {
  const since = WEEK0 + weekNum() * 7 * 864e5;
  const c = await env.DB.prepare("SELECT COALESCE(SUM(paid - cost), 0) AS p FROM holdings WHERE account = ? AND closed_at >= ? AND kind != 'founder'").bind(acc, since).first();
  const {results} = await env.DB.prepare("SELECT h.*, p.price_now, p.created_at AS post_created FROM holdings h JOIN posts p ON p.id = h.post WHERE h.account = ? AND h.closed_at IS NULL AND h.kind != 'founder'").bind(acc).all();
  const now = Date.now();
  const openP = results.reduce((s, h) => s + valueOf(h, now - h.post_created < IPO_MS ? IPO_PRICE : h.price_now) - h.cost, 0);
  return Math.round((c.p + openP) * 100) / 100;
}
export async function leaders(req, env) {
  const since = WEEK0 + weekNum() * 7 * 864e5;
  const {results: accs} = await env.DB.prepare("SELECT DISTINCT h.account, a.username, a.display, a.avatar FROM holdings h JOIN accounts a ON a.id = h.account WHERE (h.closed_at IS NULL OR h.closed_at >= ?) AND h.kind != 'founder' AND a.role != 'banned' LIMIT 500").bind(since).all();
  const rows = [];
  for (const r of accs) rows.push({username: r.username, display: r.display, avatar: r.avatar, profit: await weekProfit(env, r.account)});
  rows.sort((x, y) => y.profit - x.profit);
  return json({week: weekNum(), leaders: rows.slice(0, 25)}, 200, {"cache-control": "public, max-age=60"});
}
