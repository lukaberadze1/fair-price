/* Fair Price: the page. No build step.
   Products, answers, the crowd and today's attempt all live on the Fair Price API (worker/ in this repo).
   The page only ever gets a product's answer after the player has answered it. */
"use strict";
const FP = window.FP = {};
{
/* ---------------- config ---------------- */
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === "file:";
const API = new URLSearchParams(location.search).get("api") || (LOCAL ? "http://localhost:8787" : "https://fair-price-api.stopover-web.workers.dev");
const SITE = LOCAL ? "fairprice.playstopover.me" : (location.host + location.pathname).replace(/\/(index\.html)?$/, "");   // for share text
const EPOCH = Date.UTC(2026, 11, 1);

/* ---------------- small helpers ---------------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money = v => "$" + Number(v).toLocaleString("en-US", {minimumFractionDigits: v >= 1000 ? 0 : 2, maximumFractionDigits: v >= 1000 ? 0 : 2});
const cents = x => Math.max(.01, Math.round(x * 100) / 100);
const dayDate = n => new Date(EPOCH + (n - 1) * 864e5).toLocaleDateString("en-US", {month: "short", day: "numeric", timeZone: "UTC"});
const sleep = ms => new Promise(r => setTimeout(r, REDUCED ? 0 : ms));
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const store = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
};
/* Product pictures: none until real ones exist (Luka, 5 Dec: no emoji). When the server sends p.img, it's shown. */
const pic = (p, cls = "") => p.img ? `<div class="pic photo ${cls}"><img src="${esc(/^https?:/.test(p.img) ? p.img : API + p.img)}" alt="" width="640" height="640" onerror="this.parentNode.remove()"></div>` : "";
function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2200); }
Object.assign(FP, {$, esc, money, store, pic, toast, API});

/* ---------------- the server ---------------- */
const PLAYER = "fair-price-player";
const getPlayer = () => store.get(PLAYER);
async function api(path, body, method) {
  const headers = {}, id = getPlayer(), tok = store.get("fair-price-token");
  if (id) headers["x-player"] = id;
  if (tok) headers.authorization = "Bearer " + tok;
  if (store.get("fair-price-mode") === "adult") headers["x-mode"] = "adult";   // the server only honours it for 18+ accounts
  if (body !== undefined && !(body instanceof FormData)) headers["content-type"] = "application/json";
  let res;
  try { res = await fetch(API + path, {method: method || (body !== undefined ? "POST" : "GET"), headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body)}); }
  catch { const e = new Error("Can't reach the Fair Price server. Check your connection."); e.status = 0; throw e; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || "Something went wrong"); e.status = res.status; throw e; }
  return data;
}
async function ensurePlayer() {
  if (getPlayer()) return;
  const {player} = await api("/api/player", {});
  store.set(PLAYER, player);
}
Object.assign(FP, {api, ensurePlayer});

/* ---------------- sound and touch feedback ---------------- */
let muted = store.get("fair-price-muted", true), AC = null;
function tone(freq, dur, type = "sine", vol = .2, when = 0, slide = 0) {
  if (muted) return;
  AC = AC || new (window.AudioContext || window.webkitAudioContext)();
  const t = AC.currentTime + when, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  stamp: () => { tone(120, .25, "square", .25, 0, 40); tone(60, .3, "sine", .4); },
  coin: () => { tone(988, .08, "square", .12); tone(1319, .25, "square", .12, .08); },
  tick: () => tone(1800, .03, "square", .06),
  wrong: () => { tone(220, .18, "sawtooth", .12); tone(165, .3, "sawtooth", .12, .15); },
  register: () => { tone(1568, .4, "triangle", .15); tone(2093, .5, "triangle", .12, .12); for (let i = 0; i < 6; i++) tone(300 + i * 40, .04, "square", .05, .3 + i * .04); },
  click: () => tone(600, .04, "triangle", .08),
};
const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
function setMute(m) { muted = m; store.set("fair-price-muted", m); $("mute").textContent = m ? "🔇" : "🔊"; $("mute").setAttribute("aria-pressed", String(m)); $("mute").title = m ? "Sound is off" : "Sound is on"; }
$("mute").onclick = () => { setMute(!muted); if (!muted) sfx.coin(); };
setMute(muted);
Object.assign(FP, {sfx, buzz});

/* ---------------- routes ---------------- */
let OFFSET = 0, S = null, G = null, timer = null, busy = false, keyHandler = null;
const now = () => Date.now() + OFFSET;   // the server's clock, so the timer agrees with it
const ROUTES = {};
FP.route = (name, fn) => { ROUTES[name] = fn; };
function go() {
  clearInterval(timer); keyHandler = null; window.scrollTo(0, 0);
  const [name = "", ...args] = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const tab = FP.navFor?.[name] || name || "today";
  document.querySelectorAll("#nav a").forEach(a => { if (a.dataset.r === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  (ROUTES[name || "today"] || ROUTES.today)(...args);
}
addEventListener("hashchange", go);
FP.go = go;
document.addEventListener("keydown", e => {
  if (!keyHandler || e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range";
  keyHandler(e, typing);
});
FP.setKeys = fn => { keyHandler = fn; };

function oops(e, retry) {
  clearInterval(timer); busy = false;
  $("app").innerHTML = `<div class="stage"><div class="tagwrap"><div class="tag"><div class="kicker"><span>Hold on</span></div>
    <p class="name">Hold on.</p><p class="desc">${esc(e.message || "Can't reach the Fair Price server.")}</p></div></div>
    <div class="panel"><button class="btn go wide" id="retry">Try again</button></div></div>`;
  $("retry").onclick = retry || go;
}
FP.oops = oops;

/* ---------------- today ---------------- */
async function loadToday() {
  S = await api("/api/today");
  if (S.player === null && getPlayer()) store.del(PLAYER);   // the server doesn't know this id any more
  OFFSET = S.now - Date.now();
  if (S.result) store.set("fair-price-day-" + S.day, {total: S.result.total, max: S.result.max});
  showStreak(S.streak);
  return S;
}
function showStreak(st) {
  const el = $("streak");
  if (!st || !st.current) { el.hidden = true; return; }
  el.hidden = false; el.innerHTML = `🔥 <span class="mono">${st.current}</span>`;
  el.title = `${st.current} day${st.current === 1 ? "" : "s"} in a row${st.freezeReady ? " · streak freeze ready" : ""}`;
}
ROUTES.today = async () => {
  $("app").innerHTML = `<p class="muted">Loading today's products…</p>`;
  try { await loadToday(); } catch (e) { oops(e); return; }
  if (S.restocking) { restocking(); return; }
  if (S.result) { showEnd(); return; }
  const started = (S.steps || []).some(Boolean);
  if (started) { startToday(); return; }
  intro();
};
function restocking() {
  $("app").innerHTML = `<div class="stage"><div class="tagwrap"><div class="tag" style="--tilt:-2deg">
    <div class="kicker"><span>Fair Price #${S.day}</span><span>${esc(dayDate(S.day))}</span></div>
    <p class="h1">We're restocking the shelves.</p>
    <p class="desc">You've seen every product we have. New ones are on the way; until then, practise any past day.</p></div></div>
    <div class="panel"><a class="btn go wide" href="#/practice" style="display:grid;place-items:center;text-decoration:none">Practise past days</a>
    <p class="muted" style="margin:18px 0 0">Next check in</p><p class="count" id="cd"></p></div></div>`;
  countdown();
}
function intro() {
  const R = S.rules;
  $("app").innerHTML = `<div class="stage">
    <div class="tagwrap"><div class="tag" style="--tilt:-2deg"><div class="kicker"><span>Fair Price #${S.day}</span><span>${esc(dayDate(S.day))}</span></div>
      <p class="name">Name the price. Then: real or fake?</p>
      <p class="desc">${R.perDay} strange products. Some you can actually buy. Some we made up. The last one is the Big Ticket, worth double.</p></div></div>
    <div class="panel">
      <p class="q">How it works</p>
      <ol class="hint" style="padding-left:20px;margin-bottom:22px">
        <li><b>Name the price</b> in ${R.limit} seconds, up to +${R.maxPrice}. Real products: the real price. Fake ones: what everyone else said.</li>
        <li><b>Real or fake?</b> Then say how sure you are. <b>Sure</b>: +${R.call.sure.right} right, ${R.call.sure.wrong} wrong. <b>Maybe</b>: +${R.call.maybe.right} right, ${R.call.maybe.wrong} wrong.</li>
        <li><b>One go a day</b>, the same products for everyone. New products at midnight UTC.</li>
      </ol>
      <button class="btn go wide" id="play">Play today's products</button>
      <p class="keys">Keyboard: <kbd>↑</kbd><kbd>↓</kbd> price, <kbd>Enter</kbd> lock in, <kbd>←</kbd> fake <kbd>→</kbd> real, <kbd>S</kbd> sure <kbd>M</kbd> maybe.</p>
    </div></div>`;
  $("play").onclick = startToday;
  FP.setKeys(e => { if (e.key === "Enter") { e.preventDefault(); startToday(); } });
}

/* G: the game being played. prods = what can be shown now; reveals[k] = the answer, once product k is answered
   (practice has them all up front). phase: call | conf | price | reveal */
function startToday() {
  G = {n: S.day, rules: S.rules, prods: S.products, reveals: [], i: 0, calls: [], sure: [], guesses: [], pts: [], t0: null, practice: false, phase: "price"};
  const steps = S.steps || [];
  for (const [k, s] of steps.entries()) {
    if (!s) break;
    G.i = k;
    if (s.reveal) { G.calls[k] = s.call; G.sure[k] = s.sure; G.reveals[k] = s.reveal; G.guesses[k] = s.guess; G.pts[k] = s.pts; }
    else { G.t0 = s.startedAt; if (s.priced) G.guesses[k] = s.guess; }
  }
  const k = G.i, s = steps[k];
  if (s && s.reveal) { if (k === G.prods.length - 1) ROUTES.today(); else { G.i++; G.t0 = null; render("price"); } }
  else if (s && s.priced) render("call");
  else if (s && now() - s.startedAt < G.rules.limit * 1000) render("price");
  else if (s) { G.phase = "price"; submit(true); }   // the clock kept running while the page was closed
  else render("price");
}
async function startPractice(n) {
  $("app").innerHTML = `<p class="muted">Loading day #${n}…</p>`;
  let d;
  try { d = await api("/api/day/" + n); } catch (e) { oops(e); return; }
  G = {n, rules: d.rules, prods: d.reveals, reveals: d.reveals, i: 0, calls: [], sure: [], guesses: [], pts: [], t0: null, practice: true, phase: "price"};
  render("price");
}
const total = () => G.pts.reduce((a, b) => a + (b ? b.total : 0), 0);

function tagHTML(p, stamp = "") {
  const big = p.big || G.i === G.prods.length - 1;
  return `<div class="tagwrap" id="tw"><div class="tag" id="tag" style="--tilt:${G.i % 2 ? 1.2 : -1.2}deg">${stamp}
    <span class="swipehint real" id="hr">REAL</span><span class="swipehint fake" id="hf">FAKE</span>
    <div class="kicker"><span>${big ? `<span class="bigflag">BIG TICKET ×${G.rules.bigX}</span>` : `Product ${G.i + 1} of ${G.prods.length}`}</span><span>${G.practice ? "Practice · " : ""}#${G.n}</span></div>
    ${pic(p)}<p class="name">${esc(p.name)}</p><p class="desc">${esc(p.desc)}</p><div id="tagres"></div></div></div>`;
}
function steps() {
  return `<div class="steps">${G.prods.map((_, k) => `<i class="${k <= G.i ? "on" : ""} ${k === G.prods.length - 1 ? "big" : ""}"></i>`).join("")}</div>
    <div class="bar"><span>${G.practice ? "Practice: only today counts" : "Product " + (G.i + 1) + " of " + G.prods.length}</span><span class="score" id="sc">${total()} pts</span></div>`;
}
function render(phase) {
  G.phase = phase;
  const p = G.prods[G.i];
  if (phase === "reveal") { showReveal(); return; }
  $("app").innerHTML = `<div class="stage">${tagHTML(p)}<div class="panel" id="panel">${steps()}<div id="ctl"></div></div></div>`;
  if (phase === "call") showCall(); else if (phase === "conf") showConf(); else showPrice();
  toPanel();
}
/* On a narrow screen the tag sits above the controls: bring the controls into view after the call. */
function toPanel() { if (innerWidth < 860 && G.phase === "conf" && $("panel")) $("panel").scrollIntoView({block: "start", behavior: REDUCED ? "auto" : "smooth"}); }

function showCall() {
  const g = G.guesses[G.i];
  $("ctl").innerHTML = `<p class="q">Does this really exist?</p><p class="hint">${g ? `Your price, ${money(g)}, is locked in. ` : ""}Swipe the tag, or pick one.</p>
    <div class="row"><button class="btn call fake" id="no">← Fake</button><button class="btn call real" id="yes">Real →</button></div>
    <p class="keys"><kbd>←</kbd> or <kbd>F</kbd> fake · <kbd>→</kbd> or <kbd>R</kbd> real</p>`;
  const pick = c => { if (G.phase !== "call") return; G.calls[G.i] = c; sfx.click(); render("conf"); };
  $("yes").onclick = () => pick(true);
  $("no").onclick = () => pick(false);
  swipe($("tag"), pick);
  FP.setKeys(e => {
    if (e.key === "ArrowRight" || e.key.toLowerCase() === "r") { e.preventDefault(); pick(true); }
    if (e.key === "ArrowLeft" || e.key.toLowerCase() === "f") { e.preventDefault(); pick(false); }
  });
}
function swipe(el, pick) {
  let x0 = null, dx = 0;
  el.onpointerdown = e => { x0 = e.clientX; dx = 0; el.classList.add("dragging"); el.setPointerCapture(e.pointerId); };
  el.onpointermove = e => {
    if (x0 == null) return;
    dx = e.clientX - x0;
    el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    $("hr").style.opacity = Math.max(0, Math.min(1, dx / 110)); $("hf").style.opacity = Math.max(0, Math.min(1, -dx / 110));
  };
  el.onpointerup = el.onpointercancel = () => {
    if (x0 == null) return;
    x0 = null; el.classList.remove("dragging"); el.style.transform = ""; $("hr").style.opacity = 0; $("hf").style.opacity = 0;
    if (Math.abs(dx) > 110) pick(dx > 0);
  };
}
function showConf() {
  const R = G.rules, c = G.calls[G.i];
  $("ctl").innerHTML = `<p class="q">You said <span style="color:${c ? "var(--green)" : "var(--red)"}">${c ? "real" : "fake"}</span>. How sure?</p>
    <p class="hint">Then the answer.</p>
    <div class="conf">
      <button class="btn" id="sure"><b>Sure</b><span class="mono">+${R.call.sure.right * mult()} right · ${R.call.sure.wrong * mult()} wrong</span></button>
      <button class="btn" id="maybe"><b>Maybe</b><span class="mono">+${R.call.maybe.right * mult()} right · ${R.call.maybe.wrong * mult()} wrong</span></button>
    </div>
    <p class="keys"><kbd>S</kbd> sure · <kbd>M</kbd> maybe · <button class="chip" id="back" style="margin-left:6px">Change my call</button></p>`;
  const pick = async sure => {
    if (busy || G.phase !== "conf") return;
    G.sure[G.i] = sure; sfx.click();
    if (G.practice) {
      const R = G.reveals[G.i], x = mult(), cr = G.rules.call[sure ? "sure" : "maybe"], g = G.guesses[G.i];
      const call = (G.calls[G.i] === R.real ? cr.right : cr.wrong) * x, price = (g ? pricePts(g, R.target) : 0) * x;
      G.pts[G.i] = {call, price, total: call + price, timeUp: !g, big: x > 1};
      render("reveal"); return;
    }
    busy = true;
    try {
      const r = await api("/api/call", {day: G.n, idx: G.i, call: G.calls[G.i], sure});
      G.calls[G.i] = r.call; G.sure[G.i] = r.sure; G.guesses[G.i] = r.guess; G.pts[G.i] = r.pts; G.reveals[G.i] = r.reveal;
      if (r.result) { G.result = r.result; S.result = r.result; S.streak = r.streak; showStreak(r.streak); }
    } catch (e) { busy = false; if (e.status === 409 && /Already answered|day is over/.test(e.message)) { ROUTES.today(); return; } oops(e, ROUTES.today); return; }
    busy = false; render("reveal");
  };
  $("sure").onclick = () => pick(true);
  $("maybe").onclick = () => pick(false);
  $("back").onclick = () => render("call");
  FP.setKeys(e => {
    const k = e.key.toLowerCase();
    if (k === "s" || k === "1") { e.preventDefault(); pick(true); }
    if (k === "m" || k === "2") { e.preventDefault(); pick(false); }
    if (e.key === "Escape" || e.key === "Backspace") { e.preventDefault(); render("call"); }
  });
}
const mult = () => G.i === G.prods.length - 1 ? G.rules.bigX : 1;

/* The log-scale price slider: $1 to $10,000 for every product, always starting at $100. Type to fine-tune. */
const range = () => [1, 10000];   // the same for every product, Big Ticket too, so the slider gives nothing away
const toPrice = v => { const [lo, hi] = range(); return niceRound(lo * Math.pow(hi / lo, v / 1000)); };
const toSlider = p => { const [lo, hi] = range(); return Math.round(1000 * Math.log(Math.min(hi, Math.max(lo, p)) / lo) / Math.log(hi / lo)); };
function niceRound(x) { const d = x < 10 ? .05 : x < 100 ? .5 : x < 1000 ? 5 : 50; return cents(Math.round(x / d) * d); }
const parse = s => { const v = parseFloat(String(s).replace(/[$,\s]/g, "")); return isFinite(v) && v > 0 && v < 1e6 ? cents(v) : null; };
const fmtIn = v => v >= 1000 ? String(Math.round(v)) : v.toFixed(2);

function showPrice() {
  const [lo, hi] = range();
  $("ctl").innerHTML = `<p class="q">What's the price?</p>
    <p class="hint">If it's real, guess what it really costs. If it's fake, guess what everyone else will say.</p>
    <label class="price"><b>$</b><input id="g" inputmode="decimal" autocomplete="off" aria-label="Your price in dollars"></label>
    <input class="slider" id="sl" type="range" min="0" max="1000" step="1" aria-label="Price, from ${money(lo)} to ${money(hi)}">
    <div class="ticks"><span>${money(lo)}</span><span>${money(Math.sqrt(lo * hi))}</span><span>${money(hi)}</span></div>
    <div class="timer" id="tm"><div class="t"><i id="ti"></i></div><span class="s" id="ts"></span></div>
    <p class="err" id="err"></p>
    <button class="btn go wide" id="lock">Lock it in</button>
    <p class="keys"><kbd>↑</kbd><kbd>↓</kbd> nudge · <kbd>Shift</kbd> for big steps · <kbd>Enter</kbd> lock in</p>`;
  const sl = $("sl"), gi = $("g");
  const start = G.guess0 || Math.sqrt(lo * hi);
  G.touched = false;
  const fromSlider = () => { const v = toPrice(+sl.value); gi.value = fmtIn(v); sl.style.setProperty("--fill", sl.value / 10 + "%"); };
  sl.value = toSlider(start); fromSlider();
  sl.oninput = () => { G.touched = true; fromSlider(); };
  gi.oninput = () => { G.touched = true; const v = parse(gi.value); if (v) { sl.value = toSlider(v); sl.style.setProperty("--fill", sl.value / 10 + "%"); } };
  gi.onfocus = () => gi.select();
  sl.focus();
  if (!G.t0) {
    if (G.practice) G.t0 = now();
    else {   // the server starts this product's timer; its clock is the one that counts
      $("lock").disabled = true;
      ensurePlayer().then(() => api("/api/start", {day: G.n, idx: G.i})).then(r => { G.t0 = r.startedAt; if (G.phase === "price") showPrice(); })
        .catch(e => { if (e.status === 409 && /day is over/.test(e.message)) ROUTES.today(); else oops(e, ROUTES.today); });
      $("ti").style.width = "100%"; $("ts").textContent = G.rules.limit;
      return;
    }
  }
  const t0 = G.t0, L = G.rules.limit;
  let lastTick = null;
  clearInterval(timer);
  const tickFn = () => {
    const left = Math.max(0, L - (now() - t0) / 1000);
    $("ti").style.width = (left / L * 100) + "%";
    $("ts").textContent = Math.ceil(left);
    $("tm").classList.toggle("low", left < 5);
    if (left < 5 && Math.ceil(left) !== lastTick && left > 0) { lastTick = Math.ceil(left); sfx.tick(); }
    if (!left) submit(true);
  };
  tickFn(); timer = setInterval(tickFn, 100);
  $("lock").onclick = () => submit(false);
  FP.setKeys((e, typing) => {
    if (e.key === "Enter") { e.preventDefault(); submit(false); return; }
    if (typing) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (document.activeElement === sl) return;   // the slider handles its own arrows
      e.preventDefault(); G.touched = true;
      sl.value = Math.max(0, Math.min(1000, +sl.value + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 50 : 8))); fromSlider();
    }
  });
}
async function submit(timeUp) {
  if (busy || G.phase !== "price") return;
  const typed = $("g") ? parse($("g").value) : null;
  const g = timeUp ? (G.touched ? typed : null) : typed;   // when time runs out, a price you set still counts
  if (!g && !timeUp) { $("err").textContent = "Type a price, like 12.49"; return; }
  clearInterval(timer);
  if (G.practice) G.guesses[G.i] = g;
  else {
    busy = true;
    try { const r = await api("/api/answer", {day: G.n, idx: G.i, guess: g}); G.guesses[G.i] = r.guess; }
    catch (e) { busy = false; if (e.status === 409 && /Already answered|day is over/.test(e.message)) { ROUTES.today(); return; } oops(e, ROUTES.today); return; }
    busy = false;
  }
  if (timeUp && !g) toast("Time's up: no price this time.");
  sfx.click(); render("call");
}
const pricePts = (g, t) => g > 0 ? Math.round(G.rules.maxPrice * Math.max(0, 1 - Math.abs(Math.log(g / t)) / Math.log(3))) : 0;

/* ---------------- the reveal: stamp, the crowd falls in, the price counts up, your marker drops ---------------- */
async function showReveal() {
  const R = G.reveals[G.i], g = G.guesses[G.i], s = G.pts[G.i], last = G.i === G.prods.length - 1;
  const right = G.calls[G.i] === R.real;
  $("app").innerHTML = `<div class="stage">${tagHTML(R)}<div class="panel" id="panel">${steps()}<div id="ctl"></div></div></div>`;
  const tag = $("tag");
  if (innerWidth < 860) tag.scrollIntoView({block: "start"});
  const [lo, hi] = R.range, pos = v => Math.min(98, Math.max(2, 100 * Math.log(v / lo) / Math.log(hi / lo)));
  const maxH = Math.max(...R.hist, .001);
  $("ctl").innerHTML = `
    <p class="q" id="verdict">&nbsp;</p>
    <div class="chart" aria-hidden="true"><div class="bars">${R.hist.map(() => "<i></i>").join("")}</div>
      <i class="m t ${pos(R.target) > 70 ? "flip" : ""}" id="mt" style="left:${pos(R.target)}%"><span>${R.real ? "real" : "crowd"} <span id="cu">$0</span></span></i>
      ${g ? `<i class="m u ${pos(g) > 70 ? "flip" : ""}" id="mu" style="left:${pos(g)}%"><span>you ${money(g)}</span></i>` : ""}</div>
    <p class="small" style="color:var(--on-bg-soft);margin:0 0 18px">Every player's guess, from ${money(lo)} to ${money(hi)}.${R.players ? "" : " Early crowd: few real players yet."}</p>
    <div class="ptsline" id="pl"></div>
    <p class="stat" id="st"></p>
    <button class="btn go wide" id="next">${last ? "See your receipt" : "Next product"}</button>
    <p class="keys"><kbd>Enter</kbd> ${last ? "see your receipt" : "next product"}</p>`;
  let done = false;
  const next = () => { if (!done) return; if (last) finish(); else { G.i++; G.t0 = null; G.guess0 = null; render("price"); } };
  $("next").onclick = next;
  FP.setKeys(e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); next(); } });

  // 1. the tag shakes and the stamp slams down
  await sleep(120);
  tag.classList.add("shake");
  tag.insertAdjacentHTML("afterbegin", `<div class="stamp ${R.real ? "real" : "fake"}">${R.real ? "REAL" : "FAKE"}</div>`);
  sfx.stamp(); buzz(right ? 30 : [80, 40, 80]); if (!right) setTimeout(sfx.wrong, 200);
  $("verdict").innerHTML = right ? `You called it. It's <span style="color:${R.real ? "var(--green)" : "var(--red)"}">${R.real ? "real" : "fake"}</span>.` : `Fooled. It's <span style="color:${R.real ? "var(--green)" : "var(--red)"}">${R.real ? "real" : "fake"}</span>.`;
  // 2. every player's guess falls onto the strip
  await sleep(450);
  document.querySelectorAll(".chart .bars i").forEach((b, k) => setTimeout(() => { b.style.height = (R.hist[k] / maxH * 100) + "%"; }, REDUCED ? 0 : k * 22));
  // 3. the target counts up like a slot machine
  await sleep(500);
  $("mt").classList.add("show");
  const cu = $("cu"), T = R.target, t0 = performance.now(), D = REDUCED ? 0 : 900;
  await new Promise(res => { const f = t => { const k = D ? Math.min(1, (t - t0) / D) : 1; cu.textContent = money(cents(T * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  // 4. your marker drops and the points fly in
  if ($("mu")) $("mu").classList.add("show");
  await sleep(250);
  sfx.coin();
  const callTxt = `${s.call >= 0 ? "+" : ""}${s.call}`;
  $("pl").innerHTML = `<span class="sticker ${s.total < 0 ? "neg" : ""} fly">${s.total >= 0 ? "+" : ""}${s.total}</span>
    <span>call ${callTxt} (${G.sure[G.i] ? "Sure" : "Maybe"}) · price +${s.price}${s.timeUp ? " · time ran out" : ""}${s.big ? " · Big Ticket ×" + G.rules.bigX : ""}</span>`;
  $("sc").textContent = total() + " pts";
  // 5. one line of stats
  const lines = [];
  lines.push(R.real ? `<b>${R.fooled}%</b> of players thought it was fake.` : `<b>${R.fooled}%</b> of players were fooled into calling it real.`);
  if (R.closer != null) lines.push(`Your price was closer than <b>${R.closer}%</b> of players.`);
  $("st").innerHTML = lines.join("<br>");
  $("tagres").innerHTML = `<div class="res">${R.real
    ? `<div class="l"><span>Real price</span><b class="bignum">${money(R.price)}</b></div><div class="l"><span>Crowd guessed</span><b>${money(R.cp.price)}</b></div><a href="${esc(R.link)}" target="_blank" rel="noopener">See it at ${esc(R.store)} ↗</a>`
    : `<div class="l"><span>Crowd price</span><b class="bignum">${money(R.target)}</b></div><div class="l small"><span>Middle guess ${money(R.cp.median)} · average without extremes ${money(R.cp.mean)} · most common ${money(R.cp.mode)}</span></div>`}</div>`;
  done = true;
  $("next").focus({preventScroll: true});
}

/* ---------------- the receipt ---------------- */
async function finish() {
  if (G.practice) {
    const t = total();
    showEnd({day: G.n, total: t, max: G.rules.maxDay, calls: G.calls, sure: G.sure, guesses: G.guesses, pts: G.pts, practice: true}, G.reveals);
    return;
  }
  ROUTES.today();
}
const tier = s => { const base = s.price / (s.big ? 2 : 1); return base >= 80 ? 3 : base >= 40 ? 2 : base > 0 ? 1 : 0; };
function shareText(r, reveals) {
  const sq = s => ["🟥", "🟥", "🟨", "🟩"][tier(s)];
  const cells = r.pts.map((s, k) => (s.big ? "💥" : "") + (r.calls[k] === reveals[k].real ? "✅" : "❌") + sq(s));
  const fooledBy = reveals.filter((R, k) => r.calls[k] !== R.real).sort((a, b) => b.fooled - a.fooled)[0];
  const st = S && S.streak && S.streak.current > 1 && !r.practice ? ` · 🔥${S.streak.current}` : "";
  return `Fair Price #${r.day}${r.practice ? " (practice)" : ""} 🏷️\n${cells.join(" ")}\n${r.total}/${r.max}${r.beat != null ? " · top " + Math.max(1, 100 - r.beat) + "%" : ""}${st}\n${fooledBy ? "fooled by: " + fooledBy.name : "not fooled once"}\n${SITE}`;
}
function barcode(r, reveals) {
  // The day as a barcode: per product a thick bar for the call (green right, red wrong), then thin bars for the price tier,
  // with the day number's bits as thin ink bars between.
  const out = [], bits = r.day.toString(2);
  r.pts.forEach((s, k) => {
    out.push({w: 8, c: r.calls[k] === reveals[k].real ? "var(--green)" : "var(--red)"});
    for (let t = 0; t < 3; t++) out.push({w: t < tier(s) ? 4 : 2, c: t < tier(s) ? "var(--ink)" : "transparent"});
    out.push({w: 2, c: bits[k % bits.length] === "1" ? "var(--ink)" : "transparent"});
    if (s.big) out.push({w: 6, c: "var(--accent)"});
  });
  return `<div class="barcode" aria-hidden="true">${out.map(b => `<i style="--w:${b.w}px;--c:${b.c}"></i>`).join("")}</div>`;
}
function showEnd(r = S.result, reveals = (S.steps || []).map(s => s.reveal)) {
  clearInterval(timer);
  const text = shareText(r, reveals);
  const crazy = reveals.reduce((b, R) => R.fooled > b.fooled ? R : b, reveals[0]);
  $("app").innerHTML = `<div class="endgrid">
    <div class="receipt" id="rcpt">
      <h2>FAIR PRICE</h2><p class="c">#${r.day} · ${esc(dayDate(r.day))}${r.practice ? " · practice" : ""}</p><hr>
      ${reveals.map((R, k) => `<div class="li"><span>${R.big ? "💥 " : ""}${esc(R.name)}</span><b>${r.pts[k].total >= 0 ? "+" : ""}${r.pts[k].total}</b></div>
        <div class="li small"><span>${R.real ? "REAL" : "FAKE"} · you said ${r.calls[k] ? "real" : "fake"} (${r.sure[k] ? "Sure" : "Maybe"}) · ${r.guesses[k] ? money(r.guesses[k]) : "no price"}</span><span>${money(R.target)}</span></div>`).join("")}
      <hr><div class="li tot"><span>TOTAL</span><b>${r.total}</b></div>
      <div class="li small"><span>out of</span><span>${r.max}</span></div>
      ${r.beat != null ? `<div class="li"><span>Beat</span><b>${r.beat}% of players</b></div>` : ""}
      ${r.final === false ? `<p class="c">Results are still moving until midnight UTC.</p>` : ""}
      ${barcode(r, reveals)}<p class="c">${SITE}</p>
    </div>
    <div>
      <p class="h1">${r.practice ? "Practice done." : r.total >= r.max * .6 ? "Sharp shopping." : r.total >= r.max * .35 ? "Not bad at all." : "The products won today."}</p>
      <p class="lead">${r.practice ? "Practice scores don't count. Today's game is the one that counts." : `You beat ${r.beat}% of ${r.players > 1 ? r.players + " players" : "players"} today.${S.streak && S.streak.current ? ` 🔥 ${S.streak.current} day${S.streak.current === 1 ? "" : "s"} in a row.` : ""}`}</p>
      <div class="share" id="sh">${esc(text)}</div>
      <div class="row"><button class="btn go" id="img">Share picture</button><button class="btn" id="cp">Copy text</button></div>
      ${crazy ? `<div class="card" style="margin-top:22px"><p class="kicker small" style="margin:0 0 4px;text-transform:uppercase;font-weight:700">Today's craziest</p>
        <p style="font:22px var(--display);margin:0 0 6px">${esc(crazy.name)}</p>
        <p style="margin:0">${crazy.fooled}% of players got it wrong. It's ${crazy.real ? `real: ${money(crazy.price)} at <a href="${esc(crazy.link)}" target="_blank" rel="noopener">${esc(crazy.store)} ↗</a>` : "fake."}</p></div>` : ""}
      ${r.practice ? `<div class="row" style="margin-top:22px"><a class="btn ghost" href="#/practice" style="display:grid;place-items:center;text-decoration:none">More practice</a><a class="btn ghost" href="#/" style="display:grid;place-items:center;text-decoration:none">Today</a></div>`
        : `<div style="margin-top:26px"><p class="muted" style="margin:0">Next products in</p><p class="count" id="cd"></p>
           <p class="muted">Meanwhile: <a href="#/practice">practice on past days</a> or <a href="#/stats">see your stats</a>.</p></div>`}
    </div></div>`;
  sfx.register();
  $("cp").onclick = async () => {
    try { await navigator.clipboard.writeText(text); toast("Copied"); }
    catch { const rg = document.createRange(); rg.selectNodeContents($("sh")); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rg); toast("Selected: copy it now"); }
  };
  $("img").onclick = () => shareImage(r, reveals, text);
  if (!r.practice) countdown();
}
function countdown() {
  const el = $("cd"); if (!el) return;
  const f = () => {
    const ms = Math.max(0, S.ends - now()), h = Math.floor(ms / 36e5), m = Math.floor(ms % 36e5 / 6e4), s = Math.floor(ms % 6e4 / 1e3);
    el.textContent = `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    if (!ms) { clearInterval(timer); setTimeout(() => ROUTES.today(), 1500); }
  };
  f(); clearInterval(timer); timer = setInterval(f, 1000);
}

/* The share picture: a till receipt on the store wall, 1080 x 1350, made in the browser. */
async function shareImage(r, reveals, text) {
  await document.fonts.ready;
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"), css = getComputedStyle(document.documentElement), v = n => css.getPropertyValue(n).trim();
  x.fillStyle = v("--bg"); x.fillRect(0, 0, W, H);
  x.fillStyle = v("--peg"); for (let i = 12; i < W; i += 36) for (let j = 12; j < H; j += 36) { x.beginPath(); x.arc(i, j, 3.5, 0, 7); x.fill(); }
  const rx = 150, rw = W - 300, ry = 90, rh = 1110;
  x.save(); x.translate(W / 2, H / 2); x.rotate(-.015); x.translate(-W / 2, -H / 2);
  x.fillStyle = "rgba(0,0,0,.25)"; x.fillRect(rx, ry + 14, rw, rh);
  x.fillStyle = v("--paper"); x.beginPath(); x.moveTo(rx, ry); x.lineTo(rx + rw, ry); x.lineTo(rx + rw, ry + rh);
  for (let i = rx + rw; i > rx; i -= 30) { x.lineTo(i - 15, ry + rh - 18); x.lineTo(i - 30, ry + rh); }
  x.closePath(); x.fill();
  const ink = v("--ink"), mono = '"Space Mono", monospace';
  x.fillStyle = ink; x.textAlign = "center";
  x.font = `72px "Archivo Black"`; x.fillText("FAIR PRICE", W / 2, ry + 105);
  x.font = `28px ${mono}`; x.fillText(`#${r.day} · ${dayDate(r.day)}${r.practice ? " · practice" : ""}`, W / 2, ry + 155);
  const dash = yy => { x.save(); x.setLineDash([14, 10]); x.strokeStyle = "rgba(0,0,0,.35)"; x.lineWidth = 3; x.beginPath(); x.moveTo(rx + 50, yy); x.lineTo(rx + rw - 50, yy); x.stroke(); x.restore(); };
  dash(ry + 195);
  let y = ry + 255;
  x.textAlign = "left";
  reveals.forEach((R, k) => {
    const s = r.pts[k], ok = r.calls[k] === R.real;
    x.fillStyle = ok ? v("--green") : v("--red"); x.fillRect(rx + 50, y - 30, 14, 40);
    x.fillStyle = ink; x.font = `bold 34px ${mono}`;
    let name = (R.big ? "★ " : "") + R.name; while (x.measureText(name).width > rw - 300) name = name.slice(0, -2) + "…";
    x.fillText(name, rx + 84, y);
    x.textAlign = "right"; x.fillText((s.total >= 0 ? "+" : "") + s.total, rx + rw - 50, y); x.textAlign = "left";
    x.font = `24px ${mono}`; x.fillStyle = "rgba(0,0,0,.6)";
    x.fillText(`${R.real ? "REAL" : "FAKE"} · ${r.sure[k] ? "SURE" : "MAYBE"} · ${r.guesses[k] ? ["way off", "far off", "close", "spot on"][tier(s)] : "no price"}`, rx + 84, y + 36);
    y += 100;
  });
  dash(y - 35);
  x.fillStyle = ink; x.font = `bold 56px ${mono}`; x.fillText("TOTAL", rx + 50, y + 50);
  x.textAlign = "right"; x.fillText(`${r.total}`, rx + rw - 50, y + 50);
  x.font = `26px ${mono}`; x.fillText(`/ ${r.max}`, rx + rw - 50, y + 90);
  x.textAlign = "left";
  if (r.beat != null) x.fillText(`top ${Math.max(1, 100 - r.beat)}% of players${S.streak && S.streak.current > 1 ? "  ·  " + S.streak.current + " days in a row" : ""}`, rx + 50, y + 90);
  // barcode
  const bw = r.pts.reduce((a, s) => a + 24 + 45 + (s.big ? 20 : 0) + 14, 0) - 14;
  let bx = W / 2 - bw / 2; const by = y + 125;
  r.pts.forEach((s, k) => {
    x.fillStyle = r.calls[k] === reveals[k].real ? v("--green") : v("--red"); x.fillRect(bx, by, 18, 110); bx += 24;
    for (let t = 0; t < 3; t++) { if (t < tier(s)) { x.fillStyle = ink; x.fillRect(bx, by, 9, 110); } bx += 15; }
    if (s.big) { x.fillStyle = v("--accent"); x.fillRect(bx, by, 14, 110); bx += 20; }
    bx += 14;
  });
  x.fillStyle = ink; x.font = `24px ${mono}`; x.textAlign = "center"; x.fillText(SITE, W / 2, by + 145);
  x.restore();
  // a price-gun sticker with the score
  x.save(); x.translate(W - 200, H - 120); x.rotate(-.06); x.fillStyle = v("--accent"); x.fillRect(-120, -55, 240, 110);
  x.fillStyle = v("--on-accent"); x.font = `bold 54px ${mono}`; x.textAlign = "center"; x.fillText(String(r.total), 0, 20); x.restore();
  const blob = await new Promise(res => c.toBlob(res, "image/png"));
  const file = new File([blob], `fair-price-${r.day}.png`, {type: "image/png"});
  if (navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file], text}); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast("Picture saved");
}

/* ---------------- practice ---------------- */
ROUTES.practice = async n => {
  if (n) { startPractice(+n); return; }
  if (!S) { try { await loadToday(); } catch (e) { oops(e); return; } }
  const days = []; for (let d = Math.min(S.day - 1, S.lastDay || Infinity); d >= 1; d--) days.push(d);
  $("app").innerHTML = `<p class="h1">Practice</p><p class="lead">Every finished day, with the final crowd. Play as often as you like; only today counts.</p>
    ${days.length ? `<div class="days">${days.map(d => { const r = store.get("fair-price-day-" + d); return `<button data-n="${d}"><b>#${d}</b><small>${esc(dayDate(d))} · ${r ? r.total + " pts" : "not played"}</small></button>`; }).join("")}</div>` : `<p class="muted">No finished days yet. Come back tomorrow.</p>`}`;
  document.querySelectorAll(".days button").forEach(b => b.onclick = () => { location.hash = "#/practice/" + b.dataset.n; });
};

/* ---------------- stats ---------------- */
ROUTES.stats = async () => {
  $("app").innerHTML = `<p class="muted">Loading your stats…</p>`;
  if (!getPlayer()) { $("app").innerHTML = `<p class="h1">Stats</p><p class="lead">Play today's products first. Your stats start with your first game.</p><a class="btn go" href="#/" style="display:inline-grid;place-items:center;text-decoration:none">Play today</a>`; return; }
  let m;
  try { m = await api("/api/me"); } catch (e) { oops(e); return; }
  const st = m.stats, max = Math.max(...m.history.map(h => h.total), 1);
  const lean = st.calls < 5 ? "Play a few days to see this." : st.lean < -5 ? `You usually guess ${-st.lean}% too low.` : st.lean > 5 ? `You usually guess ${st.lean}% too high.` : "Your guesses aren't too high or too low on average.";
  $("app").innerHTML = `<div class="endgrid">
    <div class="receipt"><h2>${esc(st.title.name)}</h2><p class="c">${esc(st.title.why)}</p><hr>
      <div class="li"><span>Days in a row</span><b>🔥 ${m.streak.current}</b></div>
      <div class="li"><span>Best streak</span><b>${m.streak.best}</b></div>
      <div class="li"><span>Streak freeze</span><b>${m.streak.freezeReady ? "ready" : "used this week"}</b></div>
      <hr><div class="li"><span>Days played</span><b>${m.played}</b></div>
      <div class="li"><span>Average score</span><b>${m.average}</b></div>
      <div class="li"><span>Best score</span><b>${m.best} / ${m.max}</b></div>
      <hr><div class="li"><span>Right calls</span><b>${st.callPct}%</b></div>
      <div class="li"><span>Spotted real</span><b>${st.realSpot}%</b></div>
      <div class="li"><span>Spotted fake</span><b>${st.fakeSpot}%</b></div>
      <div class="li"><span>Went Sure</span><b>${st.surePct}%</b></div>
      <div class="li"><span>Sure and right</span><b>${st.sureRightPct}%</b></div>
      <div class="li"><span>Typical price miss</span><b>${st.typicalMiss}%</b></div></div>
    <div><p class="h1">Your stats</p><p class="lead">${esc(lean)} A streak freeze covers one missed day a week, by itself.</p>
      <div class="card"><p style="font:20px var(--display);margin:0">Your scores</p>
        ${m.history.length ? `<div class="spark">${m.history.map(h => `<i title="#${h.day}: ${h.total}" style="height:${Math.max(2, h.total / max * 100)}%"></i>`).join("")}</div>
        <p class="small" style="margin:8px 0 0">The last ${m.history.length} day${m.history.length === 1 ? "" : "s"} you played.</p>` : `<p class="small">Finish a day to see your scores here.</p>`}</div></div></div>`;
};

// Other scripts (js/board.js) add their routes before the first render.
if (document.readyState === "loading") addEventListener("DOMContentLoaded", go); else setTimeout(go);
}
if ("serviceWorker" in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) navigator.serviceWorker.register("sw.js").catch(() => {});
