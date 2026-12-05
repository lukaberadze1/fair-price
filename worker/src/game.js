/* The daily game's rules. Everything here runs on the server, so answers never reach a player early.
   Pure functions only: no database. index.js feeds in the real players' guesses. */
import { PRODUCTS } from "./products.js";

export const EPOCH = Date.UTC(2026, 11, 1);   // day #1 = 1 Dec 2026, midnight UTC, the same day for everyone
export const PER_DAY = 5;                     // the last one is the Big Ticket
export const LIMIT = 25;                      // seconds to name a price, starting when the slider appears
export const GRACE = 3;                       // seconds of slack for network lag
export const MIN_MS = 400;                    // faster answers still score, but stay out of the crowd
export const MAXPRICE = 100;
export const CALL = {sure: {right: 75, wrong: -25}, maybe: {right: 40, wrong: 0}};
export const BIG_X = 2;                       // Big Ticket multiplier
export const BOTS = 30, BOT_FADE = 200;       // bots fade out as real guesses reach 200
export const MAX_DAY = PER_DAY * MAXPRICE + (PER_DAY - 1 + BIG_X) * CALL.sure.right + (BIG_X - 1) * MAXPRICE;

export const dayNum = (ms = Date.now()) => Math.floor((ms - EPOCH) / 864e5) + 1;
export const dayDate = n => new Date(EPOCH + (n - 1) * 864e5).toISOString().slice(0, 10);
export const dayEnds = n => EPOCH + n * 864e5;

export function hash(s) { let h = 1779033703 ^ s.length; for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } return h >>> 0; }
export function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
export const cents = x => Math.max(.01, Math.round(x * 100) / 100);
function shuffle(a, seed) { const r = rng(hash(seed)); a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------------- WHICH PRODUCTS ON WHICH DAY ----------------
   Three pools, shuffled batch by batch with fixed seeds: everyday real, everyday fake, Big Ticket (real or fake).
   Each day takes 4 everyday products and 1 Big Ticket, with 2 or 3 real products in all (seeded per day),
   and walks through each pool in order. Nothing ever repeats. */
/* Each batch of products is shuffled on its own and appended after the earlier batches, so adding a batch
   never moves a product that an earlier day already uses (as long as no pool has run out and wrapped). */
function pool(list, seed) {
  const batches = [...new Set(list.map(p => p.batch || 0))].sort((a, b) => a - b);
  return batches.flatMap(b => shuffle(list.filter(p => (p.batch || 0) === b), seed + (b ? "-" + b : "")));
}
const POOL = {
  real: pool(PRODUCTS.filter(p => !p.big && p.real), "fp-real"),
  fake: pool(PRODUCTS.filter(p => !p.big && !p.real), "fp-fake"),
  big:  pool(PRODUCTS.filter(p => p.big), "fp-big"),
};
const plan = [null];   // plan[n] = {real, fake, big} offsets used before day n, filled in order
function offsets(n) {
  if (!plan[1]) plan[1] = {real: 0, fake: 0, big: 0};
  for (let d = plan.length; d <= n; d++) {
    const prev = plan[d - 1], m = mix(d - 1);
    plan[d] = {real: prev.real + m.real, fake: prev.fake + m.fake, big: prev.big + 1};
  }
  return plan[n];
}
function mix(n) {
  const big = POOL.big[(n - 1) % POOL.big.length];
  const totalReal = rng(hash("fp-mix-" + n))() < .5 ? 2 : 3;
  const real = totalReal - (big.real ? 1 : 0);
  return {big, real, fake: PER_DAY - 1 - real};
}
/* Products never repeat: practising a past day must give nothing away about a future one. When a pool runs out,
   the days after it have no products ("restocking") until the next batch is added, which only extends this. */
export const LASTDAY = (() => {
  let n = 1;
  for (;;) {
    const o = offsets(n + 1);
    if (o.real > POOL.real.length || o.fake > POOL.fake.length || o.big > POOL.big.length) return n - 1;
    n++;
  }
})();
const cache = new Map();
/* The day's 5 products, or null when there's nothing new left for that day. */
export function dayProducts(n) {
  if (!(n >= 1 && n <= LASTDAY)) return null;
  if (cache.has(n)) return cache.get(n);
  const o = offsets(n), m = mix(n);
  const every = [
    ...Array.from({length: m.real}, (_, k) => POOL.real[o.real + k]),
    ...Array.from({length: m.fake}, (_, k) => POOL.fake[o.fake + k]),
  ];
  const list = [...shuffle(every, "fp-order-" + n), m.big];
  if (cache.size > 64) cache.clear();
  cache.set(n, list);
  return list;
}
export const isBig = idx => idx === PER_DAY - 1;

/* ---------------- THE BOTS: 30 scripted players per product, fading out as real players arrive ---------------- */
const NICE = [1,2,3,4.99,5,7.99,9.99,10,12,14.99,15,19.99,20,24.99,25,29.99,30,39.99,40,49.99,50,75,79.99,99,99.99,100,149,150,199,200,249,250,299,300,399,499,500,799,999,1000,1499,1999,2499,2999,4999];
const snap = x => NICE.reduce((b, v) => Math.abs(Math.log(v / x)) < Math.abs(Math.log(b / x)) ? v : b, NICE[0]);
export function bots(p) {
  const r = rng(hash(p.id)), b = p.base, out = [];
  for (let i = 0; i < BOTS; i++) {
    let g;
    if (i < 15) { g = b * Math.exp(gauss(r) * .3); const e = r(); g = e < .4 ? Math.floor(g) + .99 : e < .7 ? Math.max(1, Math.round(g)) : g; } // normal guessers
    else if (i < 23) g = snap(b * Math.exp(gauss(r) * .35));          // round-number lovers
    else if (i < 27) g = b * (.3 + r() * .3);                           // lowballers
    else if (i < 29) g = b * (1.8 + r() * 1.2);                         // big spenders
    else g = r() < .5 ? (r() < .5 ? .01 : b * 40) : b * Math.exp(gauss(r) * .3); // the troll
    out.push({g: cents(g), call: r() < p.fool, sure: r() < .45});
  }
  return out;
}
export const botWeight = realCount => Math.max(0, 1 - realCount / BOT_FADE);

/* ---------------- THE CROWD PRICE: median, trimmed mean and mode, averaged, all weighted ---------------- */
export function crowdPrice(items) {   // items: [{g, w}]
  const s = items.filter(x => x.w > 0 && x.g > 0).sort((a, b) => a.g - b.g);
  const W = s.reduce((a, x) => a + x.w, 0);
  if (!W) return null;
  const quant = q => { let acc = 0; for (const x of s) { acc += x.w; if (acc >= q * W - 1e-9) return x.g; } return s[s.length - 1].g; };
  const median = (quant(.5) + quant(.5 + 1e-6)) / 2;
  let sum = 0, ws = 0, acc = 0;               // trimmed mean: drop the lowest and highest 10% of weight
  for (const x of s) {
    const lo = Math.max(acc, .1 * W), hi = Math.min(acc + x.w, .9 * W);
    if (hi > lo) { sum += x.g * (hi - lo); ws += hi - lo; }
    acc += x.w;
  }
  const mean = ws ? sum / ws : median;
  const counts = new Map();
  for (const x of s) { const k = Number(x.g.toPrecision(2)); counts.set(k, (counts.get(k) || 0) + x.w); }
  let mode = median, best = 0;
  for (const [k, c] of counts) if (c > best + 1e-9 || (Math.abs(c - best) < 1e-9 && Math.abs(k - median) < Math.abs(mode - median))) { best = c; mode = k; }
  return {median: cents(median), mean: cents(mean), mode: cents(mode), price: cents((median + mean + mode) / 3)};
}

/* ---------------- SCORING ---------------- */
export const pricePts = (g, t) => g > 0 ? Math.round(MAXPRICE * Math.max(0, 1 - Math.abs(Math.log(g / t)) / Math.log(3))) : 0;
export function callPts(call, sure, real) { const c = sure ? CALL.sure : CALL.maybe; return call === real ? c.right : c.wrong; }
export function score(p, idx, call, sure, guess, target) {
  const x = isBig(idx) ? BIG_X : 1;
  const c = callPts(call, sure, p.real) * x, pr = (guess ? pricePts(guess, target) : 0) * x;
  return {call: c, price: pr, total: c + pr, timeUp: !guess, big: x > 1};
}

/* What a player may see before answering. */
export const publicProduct = (p, idx) => ({id: p.id, name: p.name, desc: p.desc, img: "/api/pic/" + p.id, big: isBig(idx)});

/* Combine the bots and the real players' guesses into everything the reveal needs.
   real: [{g, call}] valid real guesses (players' own guesses excluded by the caller when needed). */
export function crowd(p, real) {
  const B = bots(p), w = botWeight(real.length);
  const items = [...real.map(x => ({g: x.g, w: 1, call: x.call})), ...B.map(x => ({g: x.g, w, call: x.call}))];
  const cp = crowdPrice(items);
  const W = items.reduce((a, x) => a + x.w, 0);
  const saidReal = Math.round(100 * items.reduce((a, x) => a + (x.call ? x.w : 0), 0) / W);
  return {items, cp, saidReal, players: real.length, botWeight: w};
}

/* The reveal for one product: answer, target, crowd shape, and how this player compares. */
export function reveal(p, idx, C, target, mine) {
  target = target ?? (p.real ? p.price : C.cp.price);
  const lo = target / 8, hi = target * 8, BINS = 25, hist = new Array(BINS).fill(0);
  for (const x of C.items) {
    if (x.g < lo || x.g > hi) continue;
    const b = Math.min(BINS - 1, Math.floor((Math.log(x.g / lo) / Math.log(hi / lo)) * BINS));
    hist[b] += x.w;
  }
  const W = C.items.reduce((a, x) => a + x.w, 0);
  const out = {
    id: p.id, name: p.name, desc: p.desc, img: "/api/pic/" + p.id, real: p.real, big: isBig(idx),
    ...(p.real ? {price: p.price, store: p.store, link: p.link} : {}),
    target, cp: C.cp, hist: hist.map(v => Math.round(v * 100) / 100), range: [cents(lo), cents(hi)],
    saidReal: C.saidReal, fooled: p.real ? 100 - C.saidReal : C.saidReal, players: C.players,
  };
  if (mine && mine.guess) {
    const err = Math.abs(Math.log(mine.guess / target));
    out.closer = Math.round(100 * C.items.reduce((a, x) => a + (Math.abs(Math.log(x.g / target)) > err ? x.w : 0), 0) / W);
  }
  return out;
}

/* Bots' day totals, to mix into "you beat X%" while there are few real players. */
export function botTotals(n, targets) {
  const prods = dayProducts(n), totals = new Array(BOTS).fill(0);
  prods.forEach((p, k) => bots(p).forEach((b, i) => { totals[i] += score(p, k, b.call, b.sure, b.g, targets[k]).total; }));
  return totals;
}
export function percentile(total, realTotals, botTot, w) {
  let below = 0, all = 0;
  const add = (v, wt) => { all += wt; below += v < total ? wt : v === total ? wt / 2 : 0; };
  realTotals.forEach(v => add(v, 1));
  botTot.forEach(v => add(v, w));
  return all ? Math.round(100 * below / all) : 50;
}

/* ---------------- STREAKS, STATS, TITLES ---------------- */
/* days: sorted list of day numbers the player finished. One missed day a week is bridged by a streak freeze. */
export function streak(days, today) {
  const set = new Set(days);
  let d = set.has(today) ? today : today - 1, n = 0, lastFreeze = Infinity;
  const freezes = [];
  while (d >= 1) {
    if (set.has(d)) { n++; d--; continue; }
    if (lastFreeze - d >= 7 && set.has(d - 1) && n > 0) { freezes.push(d); lastFreeze = d; d--; continue; }
    break;
  }
  const freezeReady = !freezes.length || today - freezes[0] >= 7;
  let best = 0, run = 0;
  for (let k = 0; k < days.length; k++) { run = k && days[k] === days[k - 1] + 1 ? run + 1 : 1; best = Math.max(best, run); }
  return {current: n, best: Math.max(best, n), freezesUsed: freezes, freezeReady};
}

/* rows: every answered play of a player: {day, idx, call, sure, guess, target, real, total} */
export function stats(rows) {
  const answered = rows.filter(r => r.real != null);
  const calls = answered.length, right = answered.filter(r => !!r.call === !!r.real).length;
  const sureRows = answered.filter(r => r.sure), sureRight = sureRows.filter(r => !!r.call === !!r.real).length;
  const priced = answered.filter(r => r.guess && r.target);
  const logs = priced.map(r => Math.log(r.guess / r.target));
  const meanLog = logs.length ? logs.reduce((a, b) => a + b, 0) / logs.length : 0;
  const meanAbs = logs.length ? logs.reduce((a, b) => a + Math.abs(b), 0) / logs.length : 0;
  const lean = Math.round((Math.exp(meanLog) - 1) * 100);   // + too high, - too low
  const realCalls = answered.filter(r => r.real), fakeCalls = answered.filter(r => !r.real);
  const s = {
    calls, callPct: calls ? Math.round(100 * right / calls) : 0,
    surePct: sureRows.length ? Math.round(100 * sureRows.length / calls) : 0,
    sureRightPct: sureRows.length ? Math.round(100 * sureRight / sureRows.length) : 0,
    lean, typicalMiss: Math.round((Math.exp(meanAbs) - 1) * 100),
    realSpot: realCalls.length ? Math.round(100 * realCalls.filter(r => r.call).length / realCalls.length) : 0,
    fakeSpot: fakeCalls.length ? Math.round(100 * fakeCalls.filter(r => !r.call).length / fakeCalls.length) : 0,
  };
  s.title = title(s);
  return s;
}
export function title(s) {
  if (s.calls < 10) return {name: "Window Shopper", why: "Play a couple more days to earn a title."};
  if (s.callPct >= 90) return {name: "Lie Detector", why: `${s.callPct}% of your calls are right.`};
  if (s.typicalMiss <= 20) return {name: "Price Gun", why: `You're usually within ${s.typicalMiss}% of the price.`};
  if (s.lean <= -25) return {name: "Bargain Hunter", why: `You guess ${-s.lean}% too low on average.`};
  if (s.lean >= 25) return {name: "Big Spender", why: `You guess ${s.lean}% too high on average.`};
  if (s.surePct >= 70 && s.sureRightPct < 60) return {name: "Loud and Wrong", why: `You go Sure ${s.surePct}% of the time and it pays off ${s.sureRightPct}% of the time.`};
  if (s.surePct >= 70) return {name: "High Roller", why: `You go Sure ${s.surePct}% of the time.`};
  if (s.surePct <= 15) return {name: "Fence Sitter", why: "You almost never go Sure."};
  if (s.fakeSpot >= 80 && s.realSpot < 60) return {name: "Professional Sceptic", why: "You think everything is fake."};
  if (s.realSpot >= 80 && s.fakeSpot < 60) return {name: "Easy Mark", why: "You believe almost anything is real."};
  return {name: "Savvy Shopper", why: `${s.callPct}% right calls, usually ${s.typicalMiss}% off the price.`};
}
