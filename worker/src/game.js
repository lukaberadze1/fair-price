/* The game's rules, moved off the page so answers never reach a player before they've answered.
   Same day order, crowd and scoring as the old index.html. */
import { PRODUCTS } from "./products.js";

export const EPOCH = Date.UTC(2026, 11, 1);           // day #1 = 1 Dec 2026, midnight UTC, the same day for everyone
export const MAXCALL = 50, MAXPRICE = 100, LIMIT = 20; // LIMIT: seconds to name a price
export const GRACE = 3;                                // seconds of slack for network lag
export const PER_DAY = 3;

export const dayNum = (ms = Date.now()) => Math.floor((ms - EPOCH) / 864e5) + 1;
export const dayDate = n => new Date(EPOCH + (n - 1) * 864e5).toISOString().slice(0, 10);

function hash(s) { let h = 1779033703 ^ s.length; for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } return h >>> 0; }
function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
export const cents = x => Math.max(.01, Math.round(x * 100) / 100);

/* The order products are played in. The first 28 keep the shuffle they launched with, so days already played don't change.
   Products added later are played in the order they're added to PRODUCTS. Products never repeat: once a product has been
   on a past day, it can't come back on a future day, so practising past days gives nothing away. */
const FIRST = 28;
const ORDER = (() => { const r = rng(hash("fair-price-pool")); const a = PRODUCTS.slice(0, FIRST).map((_, i) => i);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  for (let i = FIRST; i < PRODUCTS.length; i++) a.push(i);
  return a; })();
export const LASTDAY = Math.floor(ORDER.length / PER_DAY);   // the last day with a full set of new products
/* null when there are no new products left for that day ("restocking"). */
export const dayProducts = n => n >= 1 && n <= LASTDAY ? Array.from({length: PER_DAY}, (_, k) => PRODUCTS[ORDER[(n - 1) * PER_DAY + k]]) : null;

/* ---------------- THE CROWD: 30 scripted players per product ---------------- */
const NICE = [1,2,3,4.99,5,7.99,9.99,10,12,14.99,15,19.99,20,24.99,25,29.99,30,39.99,40,49.99,50,75,79.99,99,99.99,100,149,150,199,200,249,250,299,300,499,500,999,1000];
const snap = x => NICE.reduce((b, v) => Math.abs(Math.log(v / x)) < Math.abs(Math.log(b / x)) ? v : b, NICE[0]);
function crowd(p) {
  const r = rng(hash(p.id)), b = p.base, out = [];
  for (let i = 0; i < 30; i++) {
    let g;
    if (i < 15) { g = b * Math.exp(gauss(r) * .3); const e = r(); g = e < .4 ? Math.floor(g) + .99 : e < .7 ? Math.max(1, Math.round(g)) : g; } // normal guessers
    else if (i < 23) g = snap(b * Math.exp(gauss(r) * .35));          // round-number lovers
    else if (i < 27) g = b * (.3 + r() * .3);                           // lowballers
    else if (i < 29) g = b * (1.8 + r() * 1.2);                         // big spenders
    else g = r() < .5 ? (r() < .5 ? .01 : b * 40) : b * Math.exp(gauss(r) * .3); // the troll
    out.push({g: cents(g), real: r() < p.fool});
  }
  return out;
}
function crowdPrice(list) {
  const s = [...list].sort((a, b) => a - b), n = s.length;
  const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const cut = Math.floor(n * .1), mid = s.slice(cut, n - cut);
  const mean = mid.reduce((a, b) => a + b, 0) / mid.length;
  const counts = new Map();
  for (const v of s) { const k = Number(v.toPrecision(2)); counts.set(k, (counts.get(k) || 0) + 1); }
  let mode = median, best = 0;
  for (const [k, c] of counts) if (c > best || (c === best && Math.abs(k - median) < Math.abs(mode - median))) { best = c; mode = k; }
  return {median: cents(median), mean: cents(mean), mode: cents(mode), price: cents((median + mean + mode) / 3)};
}
export const pricePts = (g, t) => g > 0 ? Math.round(MAXPRICE * Math.max(0, 1 - Math.abs(Math.log(g / t)) / Math.log(3))) : 0;

/* What a player may see before answering. */
export const publicProduct = p => ({id: p.id, name: p.name, desc: p.desc});

/* Everything the reveal screen needs, plus each bot's points so the page can work out "you beat X%". */
export function reveal(p) {
  const bots = crowd(p), cp = crowdPrice(bots.map(b => b.g)), target = p.real ? p.price : cp.price;
  return {
    id: p.id, name: p.name, desc: p.desc, real: p.real,
    ...(p.real ? {price: p.price, store: p.store, link: p.link} : {}),
    target, cp,
    guesses: bots.map(b => b.g),
    saidReal: Math.round(100 * bots.filter(b => b.real).length / bots.length),
    botPts: bots.map(b => (b.real === p.real ? MAXCALL : 0) + pricePts(b.g, target)),
  };
}

export function score(p, call, guess) {
  const R = reveal(p);
  const c = call === p.real ? MAXCALL : 0, pr = guess ? pricePts(guess, R.target) : 0;
  return {call: c, price: pr, total: c + pr, timeUp: !guess};
}

export function beat(reveals, total) {
  const totals = reveals[0].botPts.map((_, b) => reveals.reduce((a, R) => a + R.botPts[b], 0));
  return Math.round(100 * totals.reduce((a, v) => a + (v < total ? 1 : v === total ? .5 : 0), 0) / totals.length);
}
