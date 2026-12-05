/* Nonsense Tank: the daily and weekly boards, accounts and the coin market. Loaded after js/app.js.
   Playing the daily game needs no account. Posting, voting, commenting and trading need one
   (username + password with email optional, or Google). 18+ is a date of birth in settings plus a switch:
   it changes the theme and which boards you see, nothing else. */
"use strict";
{
const {$, esc, store, toast, api, route, sfx} = FP;
const TOKEN = "fair-price-token", MODE = "fair-price-mode";
const REACTIONS = ["🔥", "😂", "🤯", "💀", "💸"];
const TEMPLATES = {problem: "The problem", product: "Meet the product", how: "How it works", reviews: "Reviews", offer: "The offer", free: "Free slide"};
const KINDS = {real: "Real product", concept: "Concept", joke: "Joke"};
const SORTS = {daily: "Today", weekly: "This week", new: "New", market: "Market"};
FP.navFor = {boards: "boards", p: "boards", new: "boards", wallet: "boards", u: "boards", me: "boards", admin: "boards", pics: "boards"};

let ME = null, CONFIG = null;
const media = k => FP.API + "/api/media/" + encodeURIComponent(k);
const coins = n => `${Math.round(n * 100) / 100 >= 1000 ? Math.round(n).toLocaleString("en-US") : (Math.round(n * 100) / 100).toLocaleString("en-US")} 🪙`;
const pct = (a, b) => b ? Math.round((a / b - 1) * 1000) / 10 : 0;
const ago = t => { const s = (Date.now() - t) / 1e3; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + "m ago" : s < 86400 ? Math.floor(s / 3600) + "h ago" : Math.floor(s / 86400) + "d ago"; };
const avatar = (a, size = 28) => `<img class="av" src="img/e/${esc(a || "1f9d1")}.webp" alt="" width="${size}" height="${size}" onerror="this.style.visibility='hidden'">`;
const who = a => `<a class="who" href="#/u/${esc(a.username)}">${avatar(a.avatar)}<span>${esc(a.display || a.username)}</span></a>`;
function spark(vals, w = 120, h = 34) {
  if (!vals || vals.length < 2) return `<svg class="sparkl" width="${w}" height="${h}" aria-hidden="true"><line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" /></svg>`;
  const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - 3 - (v - lo) / r * (h - 6)).toFixed(1)}`).join(" ");
  const up = vals[vals.length - 1] >= vals[0];
  return `<svg class="sparkl ${up ? "up" : "down"}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}" /></svg>`;
}
function change(p) {
  const c = pct(p.stock.price, p.stock.prev);
  return `<span class="chg ${c > 0 ? "up" : c < 0 ? "down" : ""}">${c > 0 ? "▲" : c < 0 ? "▼" : "•"} ${Math.abs(c)}%</span>`;
}

/* ---------------- accounts ---------------- */
function setMode(adult) {
  const on = !!(adult && ME && ME.adult);
  if (on) { store.set(MODE, "adult"); document.documentElement.dataset.mode = "adult"; }
  else { store.del(MODE); delete document.documentElement.dataset.mode; }
  document.querySelector('meta[name=theme-color]')?.setAttribute("content", on ? "#0B0B0D" : "#2343D9");
}
function showAccount() {
  const el = $("account");
  el.innerHTML = ME ? `<a class="chip me" href="#/me" title="Your account">${avatar(ME.avatar, 22)}<span>${esc(ME.username)}</span></a>`
    : `<button class="chip" id="signin">Sign in</button>`;
  if (!ME) $("signin").onclick = () => signIn();
}
async function loadMe() {
  if (!store.get(TOKEN)) { ME = null; setMode(false); showAccount(); return; }
  try { ME = (await api("/api/auth/me")).me; }
  catch (e) { if (e.status === 401 || e.status === 403) { store.del(TOKEN); ME = null; } }
  setMode(store.get(MODE) === "adult");
  showAccount();
}
function signedIn(r) {
  store.set(TOKEN, r.token); ME = r.me; showAccount(); setMode(store.get(MODE) === "adult");
  toast(r.isNew ? `Welcome, ${r.me.display}!` : `Signed in as ${r.me.username}`);
}
FP.me = () => ME;
FP.needAccount = why => new Promise(res => { if (ME) res(ME); else signIn(why, res); });

function modal(html, onClose) {
  const d = document.createElement("div");
  d.className = "modal"; d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}<button class="x" aria-label="Close">✕</button></div>`;
  document.body.append(d);
  const close = () => { d.remove(); removeEventListener("keydown", esc_); onClose && onClose(); };
  const esc_ = e => { if (e.key === "Escape") close(); };
  addEventListener("keydown", esc_);
  d.onclick = e => { if (e.target === d) close(); };
  d.querySelector(".x").onclick = close;
  setTimeout(() => d.querySelector("input,button")?.focus());
  return {el: d, close};
}
async function signIn(why = "", done) {
  CONFIG = CONFIG || await api("/api/config").catch(() => ({}));
  let mode = "in";
  const m = modal(`<p class="h2" id="st">Sign in</p>${why ? `<p class="small">${esc(why)}</p>` : ""}
    <div class="seg"><button data-m="in" aria-pressed="true">Sign in</button><button data-m="up" aria-pressed="false">New account</button></div>
    <form id="af" class="form">
      <label>Username<input name="username" autocomplete="username" required maxlength="60" placeholder="3 to 20 letters, numbers or _"></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required minlength="8" maxlength="200"></label>
      <label class="up" hidden>Email <span class="small">(optional, only for getting back in)</span><input name="email" type="email" autocomplete="email" maxlength="200"></label>
      <p class="err" id="ae"></p>
      <button class="btn go wide" id="ab">Sign in</button>
    </form>
    ${CONFIG.google ? `<div class="or"><span>or</span></div><div id="gbtn" class="gbtn"></div>` : ""}
    <p class="small">The daily game never needs an account. You need one to post products, vote, comment and trade coins.</p>`, () => done && ME && done(ME));
  const f = m.el.querySelector("#af");
  m.el.querySelectorAll(".seg button").forEach(b => b.onclick = () => {
    mode = b.dataset.m;
    m.el.querySelectorAll(".seg button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    m.el.querySelector(".up").hidden = mode !== "up";
    m.el.querySelector("#st").textContent = mode === "up" ? "New account" : "Sign in";
    m.el.querySelector("#ab").textContent = mode === "up" ? "Create account" : "Sign in";
    f.username.placeholder = mode === "up" ? "3 to 20 letters, numbers or _" : "Username or email";
    f.password.autocomplete = mode === "up" ? "new-password" : "current-password";
  });
  f.onsubmit = async e => {
    e.preventDefault();
    const b = m.el.querySelector("#ab"); b.disabled = true; m.el.querySelector("#ae").textContent = "";
    try {
      await FP.ensurePlayer().catch(() => {});   // so the daily-game streak joins the account
      const r = await api(mode === "up" ? "/api/auth/signup" : "/api/auth/login", {username: f.username.value, password: f.password.value, email: f.email.value});
      signedIn(r); m.close();
    } catch (err) { m.el.querySelector("#ae").textContent = err.message; b.disabled = false; }
  };
  if (CONFIG.google) googleButton(m.el.querySelector("#gbtn"), r => { signedIn(r); m.close(); }, msg => { m.el.querySelector("#ae").textContent = msg; });
}
function googleButton(el, ok, fail) {
  const draw = () => {
    google.accounts.id.initialize({client_id: CONFIG.google, callback: async ({credential}) => {
      try { await FP.ensurePlayer().catch(() => {}); ok(await api("/api/auth/google", {credential})); } catch (e) { fail(e.message); }
    }});
    google.accounts.id.renderButton(el, {theme: "outline", size: "large", width: 300, text: "continue_with"});
  };
  if (window.google?.accounts?.id) return draw();
  const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.onload = draw;
  s.onerror = () => fail("Google sign-in didn't load."); document.head.append(s);
}

/* ---------------- boards ---------------- */
function boardHead(active) {
  return `<div class="bhead"><div><p class="h1">${document.documentElement.dataset.mode === "adult" ? "Nonsense Tank <span class='x18'>18+</span>" : "Nonsense Tank"}</p>
      <p class="lead">Post a product, real or made up. Everyone gets 1,000 coins a day to back the ones they think will blow up.</p></div>
    <div class="bact"><a class="btn go" href="#/new">Post a product</a>${ME ? `<a class="btn ghost" href="#/wallet">Wallet</a>` : ""}</div></div>
    <div class="tabs" role="tablist">${Object.entries(SORTS).map(([k, v]) => `<a role="tab" href="#/boards/${k}" aria-selected="${k === active}">${v}</a>`).join("")}</div>`;
}
function cardHTML(p, i = 0) {
  const c = p.cover;
  const pic = c ? (c.v ? `<video src="${media(c.k)}" muted playsinline preload="metadata"></video>` : `<img src="${media(c.k)}" alt="" loading="lazy">`) : `<div class="nocover">${esc(p.title.slice(0, 1))}</div>`;
  return `<a class="pcard" href="#/p/${esc(p.id)}" style="--tilt:${[-1.2, .8, -.4, 1.1][i % 4]}deg">
    <div class="pc-top"><span class="tick">$${esc(p.ticker)}</span><span class="kind k-${esc(p.kind)}">${KINDS[p.kind] || ""}</span></div>
    <div class="cover">${pic}${p.slideCount > 1 ? `<span class="nslides">${p.slideCount}</span>` : ""}</div>
    <p class="pt">${esc(p.title)}</p><p class="pp">${esc(p.pitch)}</p>
    <div class="pc-mkt"><span class="px">${coins(p.stock.price)}</span>${change(p)}${spark(p.spark, 90, 26)}</div>
    <div class="pc-foot"><span>▲ ${p.upvotes}</span><span>💬 ${p.comments}</span><span>${Object.entries(p.reactions || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([e, n]) => `${e}${n}`).join(" ")}</span>
      <span class="by">${avatar(p.author.avatar, 18)} ${esc(p.author.username)}</span></div></a>`;
}
route("boards", async (sort = "daily") => {
  if (!SORTS[sort]) sort = "daily";
  $("app").innerHTML = boardHead(sort) + `<p class="muted">Loading…</p>`;
  let r;
  try { r = await api("/api/posts?sort=" + sort); } catch (e) { FP.oops(e); return; }
  const empty = {daily: "Nothing posted in the last 24 hours. Be the first.", weekly: "Nothing posted this week yet.", new: "No posts yet.", market: "Nothing is trading yet."}[sort];
  $("app").innerHTML = boardHead(sort) + (r.posts.length ? `<div class="pgrid">${r.posts.map(cardHTML).join("")}</div>${sort === "new" && r.posts.length >= 30 ? `<button class="btn ghost" id="more">Older posts</button>` : ""}`
    : `<div class="card empty"><p class="h2">${empty}</p><p>Got a strange product, real or invented? Post it, and the crowd decides what it's worth.</p><a class="btn go" href="#/new" style="display:inline-grid;place-items:center;text-decoration:none;padding:0 22px">Post a product</a></div>`);
  if ($("more")) $("more").onclick = async () => {
    const last = r.posts[r.posts.length - 1];
    const more = await api("/api/posts?sort=new&before=" + last.created_at).catch(e => { toast(e.message); return {posts: []}; });
    r.posts.push(...more.posts);
    document.querySelector(".pgrid").insertAdjacentHTML("beforeend", more.posts.map(cardHTML).join(""));
    if (more.posts.length < 30) $("more").remove();
  };
});

/* ---------------- one post ---------------- */
function slideHTML(s) {
  const m = s.m && s.m[0];
  return `<div class="slide t-${esc(s.t)}">${m ? `<div class="smedia">${m.v ? `<video src="${media(m.k)}" controls playsinline loop></video>` : `<img src="${media(m.k)}" alt="">`}</div>` : ""}
    <div class="stext">${s.t !== "free" ? `<span class="tpl">${esc(TEMPLATES[s.t] || "")}</span>` : ""}${s.h ? `<p class="sh">${esc(s.h)}</p>` : ""}${s.x ? `<p class="sx">${esc(s.x)}</p>` : ""}${s.ai ? `<span class="aitag">made with AI</span>` : ""}</div></div>`;
}
function commentHTML(c, replies = []) {
  return `<div class="cm${c.pinned ? " pinned" : ""}" data-id="${esc(c.id)}">
    <div class="cm-h">${who(c.author)}<span class="small">${ago(c.created_at)}${c.pinned ? " · 📌 pinned" : ""}</span></div>
    <p class="cm-t">${esc(c.text)}</p>
    <div class="cm-a"><button data-a="vote" aria-pressed="${c.voted}">▲ ${c.upvotes}</button><button data-a="reply">Reply</button>
      ${P.post.mine ? `<button data-a="pin">${c.pinned ? "Unpin" : "Pin"}</button>` : ""}${c.mine ? `<button data-a="delete">Delete</button>` : `<button data-a="report">Report</button>`}</div>
    ${replies.map(r => commentHTML(r)).join("")}</div>`;
}
let P = null;
route("p", async id => {
  $("app").innerHTML = `<p class="muted">Loading…</p>`;
  try { P = await api("/api/posts/" + encodeURIComponent(id)); } catch (e) { FP.oops(e); return; }
  drawPost(0);
});
function drawPost(slide) {
  const p = P.post, s = p.slides, h = p.history.map(x => x.price);
  const tops = P.comments.filter(c => !c.parent), kids = id => P.comments.filter(c => c.parent === id);
  $("app").innerHTML = `<p><a class="back" href="#/boards">← Boards</a></p><div class="post">
    <div class="viewer"><div class="deck" id="deck">${s.map((x, i) => `<div class="sl" ${i === slide ? "" : "hidden"}>${slideHTML(x)}</div>`).join("")}</div>
      ${s.length > 1 ? `<div class="dots"><button id="prev" aria-label="Previous slide">←</button>${s.map((_, i) => `<i class="${i === slide ? "on" : ""}"></i>`).join("")}<button id="next" aria-label="Next slide">→</button></div>` : ""}</div>
    <aside class="side">
      <div class="card ptag"><div class="kicker"><span class="tick">$${esc(p.ticker)}</span><span class="kind k-${esc(p.kind)}">${KINDS[p.kind]}</span></div>
        <p class="name">${esc(p.title)}</p><p class="desc">${esc(p.pitch)}</p>
        ${p.price ? `<p class="small" style="margin:10px 0 0">Price tag: <b>$${esc(p.price)}</b></p>` : ""}
        ${p.link ? `<p class="small" style="margin:6px 0 0"><a href="${esc(p.link)}" target="_blank" rel="noopener nofollow ugc">Where it's sold ↗</a></p>` : ""}
        <div class="byline">${who(p.author)}<span class="small">${ago(p.created_at)}</span></div>
        <div class="acts"><button class="vote" id="vote" aria-pressed="${p.voted}">▲ <b>${p.upvotes}</b></button>
          ${REACTIONS.map(e => `<button class="react" data-e="${e}" aria-pressed="${p.reacted === e}">${e} <b>${p.reactions[e] || ""}</b></button>`).join("")}</div>
        <div class="acts2"><button class="lnk" id="share">Copy link</button>${p.mine ? `<button class="lnk" id="del">Delete post</button>` : `<button class="lnk" id="rep">Report</button>`}</div></div>
      <div class="card stock">
        <div class="kicker"><span>Market</span><span>${p.stock.listed ? (p.stock.ipo ? "IPO drop: fixed price for the first hour" : "Trading") : "Delisted"}</span></div>
        <div class="srow"><span class="big">${coins(p.stock.price)}</span>${change(p)}</div>
        ${spark(h.length > 1 ? h : [p.stock.prev, p.stock.price], 300, 70)}
        <p class="small">${p.coins ? `${coins(p.coins)} backed so far.` : "No one has backed it yet."} Prices move every 15 minutes with votes, comments, reactions and coins. Quiet products fade and are delisted after 7 quiet days.</p>
        ${p.mine ? `<p class="small"><b>It's yours:</b> you hold 50 founder shares, locked for 3 days. You can't trade your own product.</p>`
          : p.stock.listed ? `<form class="trade" id="tf"><input type="number" min="1" step="1" value="${p.stock.ipo ? 50 : 100}" id="amt" aria-label="Coins"><button class="btn go" data-k="buy">Back it</button><button class="btn ghost dark" data-k="fade" title="Bet that it fades (unlocks after 7 days)">Fade it</button></form><p class="err" id="te"></p>` : ""}
      </div>
    </aside></div>
    <section class="comments"><p class="h2">Comments <span class="muted">${P.comments.length || ""}</span></p>
      <form class="cform" id="cf"><textarea id="ct" maxlength="500" placeholder="${ME ? "Say something about it" : "Sign in to comment"}" rows="2"></textarea><button class="btn go">Post</button></form>
      <div id="cms">${tops.map(c => commentHTML(c, kids(c.id))).join("") || `<p class="muted">No comments yet.</p>`}</div></section>`;
  const show = n => { slide = (n + s.length) % s.length; [...$("deck").children].forEach((el, i) => { el.hidden = i !== slide; el.querySelector("video")?.pause(); }); document.querySelectorAll(".dots i").forEach((d, i) => d.className = i === slide ? "on" : ""); };
  if ($("prev")) { $("prev").onclick = () => show(slide - 1); $("next").onclick = () => show(slide + 1); }
  FP.setKeys((e, typing) => { if (typing) return; if (e.key === "ArrowRight") show(slide + 1); if (e.key === "ArrowLeft") show(slide - 1); });
  let sx = null; $("deck").addEventListener("pointerdown", e => sx = e.clientX); $("deck").addEventListener("pointerup", e => { if (sx != null && Math.abs(e.clientX - sx) > 50) show(slide + (e.clientX < sx ? 1 : -1)); sx = null; });
  const need = async why => { try { await FP.needAccount(why); return true; } catch { return false; } };
  $("vote").onclick = async () => { if (!await need("Sign in to vote.")) return;
    try { const r = await api(`/api/posts/${p.id}/vote`, {on: !p.voted}); p.voted = r.voted; p.upvotes = r.upvotes; sfx.click(); drawPost(slide); } catch (e) { toast(e.message); } };
  document.querySelectorAll(".react").forEach(b => b.onclick = async () => { if (!await need("Sign in to react.")) return;
    const e_ = b.dataset.e; try { const r = await api(`/api/posts/${p.id}/react`, {emoji: p.reacted === e_ ? null : e_}); p.reacted = r.reacted; p.reactions = r.reactions; sfx.click(); drawPost(slide); } catch (e) { toast(e.message); } });
  $("share").onclick = () => { navigator.clipboard?.writeText(location.href).then(() => toast("Link copied"), () => toast(location.href)); };
  if ($("rep")) $("rep").onclick = () => report("post", p.id);
  if ($("del")) $("del").onclick = async () => { if (!confirm("Delete this post? Its market closes too.")) return; try { await api("/api/posts/" + p.id, undefined, "DELETE"); toast("Deleted"); location.hash = "#/boards"; } catch (e) { toast(e.message); } };
  if ($("tf")) $("tf").onsubmit = e => e.preventDefault();
  document.querySelectorAll("#tf button").forEach(b => b.onclick = async () => {
    if (!await need("Sign in to trade. You get 1,000 coins a day.")) return;
    const amt = +$("amt").value; $("te").textContent = "";
    try { const r = await api("/api/market/" + b.dataset.k, {post: p.id, coins: amt}); sfx.coin(); p.coins = (p.coins || 0) + amt;
      toast(b.dataset.k === "buy" ? `Backed $${p.ticker} with ${amt} coins` : `Faded $${p.ticker} with ${amt} coins`);
      $("te").innerHTML = `<span class="ok">Done. ${coins(r.wallet.allowance)} left today. <a href="#/wallet">Wallet →</a></span>`; }
    catch (e) { $("te").textContent = e.message; }
  });
  let replyTo = null;
  $("cf").onsubmit = async e => { e.preventDefault(); if (!await need("Sign in to comment.")) return;
    const t = $("ct").value.trim(); if (!t) return;
    try { const r = await api(`/api/posts/${p.id}/comment`, {text: t, parent: replyTo}); P.comments.push(r.comment); p.comments++; drawPost(slide); $("cms").querySelector(`[data-id="${r.comment.id}"]`)?.scrollIntoView({block: "center"}); }
    catch (err) { toast(err.message); } };
  $("cms").onclick = async e => {
    const b = e.target.closest("button[data-a]"); if (!b) return;
    const id = b.closest(".cm").dataset.id, c = P.comments.find(x => x.id === id), a = b.dataset.a;
    if (a === "reply") { replyTo = id; $("ct").placeholder = `Reply to ${c.author.display}`; $("ct").focus(); return; }
    if (a === "report") return report("comment", id);
    if (!await need("Sign in first.")) return;
    try {
      if (a === "vote") { const r = await api(`/api/comments/${id}/vote`, {on: !c.voted}); c.voted = r.voted; c.upvotes = r.upvotes; }
      if (a === "pin") { const r = await api(`/api/comments/${id}/pin`, {}); P.comments.forEach(x => x.pinned = false); c.pinned = r.pinned; }
      if (a === "delete") { if (!confirm("Delete this comment?")) return; await api(`/api/comments/${id}/delete`, {}); P.comments = P.comments.filter(x => x.id !== id && x.parent !== id); p.comments--; }
      drawPost(slide);
    } catch (err) { toast(err.message); }
  };
}
async function report(kind, id) {
  try { await FP.needAccount("Sign in to report."); } catch { return; }
  const m = modal(`<p class="h2">Report this ${kind}</p><p class="small">Three reports hide it until someone reviews it.</p>
    <form class="form" id="rf"><label>What's wrong?<select name="reason"><option>Explicit or hateful</option><option>Spam or a scam</option><option>Targets a real person</option><option>Wrong board (should be 18+)</option><option>Something else</option></select></label>
    <button class="btn go wide">Report</button></form>`);
  m.el.querySelector("#rf").onsubmit = async e => { e.preventDefault();
    try { await api("/api/report", {kind, id, reason: e.target.reason.value}); toast("Thanks. We'll take a look."); m.close(); } catch (err) { toast(err.message); } };
}

/* ---------------- posting ---------------- */
async function uploadFile(file) {
  const fd = new FormData(); fd.append("file", file, file.name || "upload");
  return api("/api/media", fd);
}
/* Pictures are shrunk to at most 1600 px and sent as WebP; videos must be 15 seconds or less. */
async function prepare(file) {
  if (file.type.startsWith("video/")) {
    const dur = await new Promise(res => { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => { res(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => res(NaN); v.src = URL.createObjectURL(file); });
    if (!(dur <= 15.5)) throw new Error("Videos can be at most 15 seconds.");
    if (file.size > 12e6) throw new Error("That video is too big (max 12 MB). Try a shorter or smaller one.");
    return file;
  }
  if (file.type === "image/gif") return file;
  const img = await createImageBitmap(file).catch(() => { throw new Error("That picture didn't open."); });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(res => c.toBlob(res, "image/webp", .86));
  return new File([blob], "picture.webp", {type: blob && blob.type === "image/webp" ? "image/webp" : "image/png"});
}
const dataUrlFile = async (src, name) => { const b = await (await fetch(src)).blob(); return new File([b], name, {type: b.type}); };

route("new", async () => {
  try { await FP.needAccount("Sign in to post a product. It takes ten seconds and no email."); } catch { return; }
  if (!ME) { location.hash = "#/boards"; return; }
  const D = store.get("fair-price-draft") || {title: "", pitch: "", kind: "concept", link: "", price: "", adult: false, slides: [{t: "product", h: "", x: "", m: []}]};
  const save = () => store.set("fair-price-draft", D);
  const adultOK = ME.adult && document.documentElement.dataset.mode === "adult";
  if (!adultOK) D.adult = false;
  const draw = () => {
    $("app").innerHTML = `<p><a class="back" href="#/boards">← Boards</a></p><p class="h1">Post a product</p>
    <p class="lead">Real or made up, serious or silly. Pitch it in up to 10 slides; the crowd backs it with coins.</p>
    <div class="compose"><form class="card form" id="pf">
      <label>Product name<input name="title" maxlength="40" required value="${esc(D.title)}" placeholder="Sockinator 3000"></label>
      <label>One-line pitch<input name="pitch" maxlength="120" required value="${esc(D.pitch)}" placeholder="A robot that finds the other sock."></label>
      <div class="row3"><label>What is it?<select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${D.kind === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <label>Price tag <span class="small">($, optional)</span><input name="price" type="number" min="0.01" step="0.01" value="${esc(D.price)}"></label></div>
      <label class="lk" ${D.kind === "real" ? "" : "hidden"}>Where it's sold <span class="small">(https link)</span><input name="link" type="url" value="${esc(D.link)}" placeholder="https://"></label>
      ${adultOK ? `<label class="check"><input type="checkbox" name="adult" ${D.adult ? "checked" : ""}> Post to the 18+ boards (funny, not explicit)</label>` : ""}
      <p class="h2" style="margin-top:18px">Slides <span class="muted">${D.slides.length}/10</span></p>
      <div id="slides">${D.slides.map((s, i) => `<div class="sedit" data-i="${i}">
        <div class="se-h"><b>${i + 1}</b><select data-f="t">${Object.entries(TEMPLATES).map(([k, v]) => `<option value="${k}" ${s.t === k ? "selected" : ""}>${v}</option>`).join("")}</select>
          <span class="sp"></span>${i ? `<button type="button" data-do="up" title="Move up">↑</button>` : ""}${i < D.slides.length - 1 ? `<button type="button" data-do="down" title="Move down">↓</button>` : ""}${D.slides.length > 1 ? `<button type="button" data-do="rm" title="Remove">✕</button>` : ""}</div>
        <div class="se-b"><div class="se-m">${s.m[0] ? (s.m[0].v ? `<video src="${media(s.m[0].k)}" muted playsinline></video>` : `<img src="${media(s.m[0].k)}" alt="">`) + `<button type="button" data-do="unmedia" class="rmm">✕</button>`
          : `<label class="drop">＋ Picture or video<input type="file" accept="image/*,video/mp4,video/webm" data-do="file" hidden></label>`}</div>
          <div class="se-t"><input data-f="h" maxlength="60" placeholder="Heading" value="${esc(s.h)}"><textarea data-f="x" maxlength="400" rows="3" placeholder="Text">${esc(s.x)}</textarea></div></div></div>`).join("")}</div>
      ${D.slides.length < 10 ? `<button type="button" class="btn ghost dark" id="add">＋ Add a slide</button>` : ""}
      <p class="err" id="pe"></p><button class="btn go wide" id="pub">Post it</button>
      <p class="small">New accounts can post 3 times a day in their first week. Nothing explicit, hateful or aimed at a real private person: reported posts are hidden.</p></form>
      <div class="studio"><div id="studio"><p class="muted">AI Studio is loading…</p></div></div></div>`;
    const f = $("pf");
    f.oninput = e => { const t = e.target;
      if (t.dataset.f) { const s = D.slides[+t.closest(".sedit").dataset.i]; s[t.dataset.f] = t.value; }
      else if (t.name === "adult") D.adult = t.checked; else if (t.name) D[t.name] = t.value;
      if (t.name === "kind") f.querySelector(".lk").hidden = t.value !== "real";
      save(); };
    f.onchange = async e => { const t = e.target; if (t.dataset.do !== "file" || !t.files[0]) return;
      const i = +t.closest(".sedit").dataset.i, lab = t.closest(".drop"); lab.firstChild.textContent = "Uploading…";
      try { const file = await prepare(t.files[0]), r = await uploadFile(file); D.slides[i].m = [{k: r.key, v: r.type.startsWith("video/") ? 1 : 0}]; save(); draw(); }
      catch (err) { $("pe").textContent = err.message; lab.firstChild.textContent = "＋ Picture or video"; } };
    f.onclick = e => { const b = e.target.closest("button[data-do]"); if (!b) return;
      const i = +b.closest(".sedit").dataset.i, S = D.slides;
      if (b.dataset.do === "rm") S.splice(i, 1);
      if (b.dataset.do === "up") [S[i - 1], S[i]] = [S[i], S[i - 1]];
      if (b.dataset.do === "down") [S[i + 1], S[i]] = [S[i], S[i + 1]];
      if (b.dataset.do === "unmedia") S[i].m = [];
      save(); draw(); };
    if ($("add")) $("add").onclick = () => { D.slides.push({t: "free", h: "", x: "", m: []}); save(); draw(); };
    f.onsubmit = async e => { e.preventDefault(); $("pub").disabled = true; $("pe").textContent = "";
      try { const r = await api("/api/posts", {...D, price: D.price || null, link: D.kind === "real" ? D.link : D.link || null});
        store.del("fair-price-draft"); sfx.register(); toast(`$${r.ticker} is live`); location.hash = "#/p/" + r.id; }
      catch (err) { $("pe").textContent = err.message; $("pub").disabled = false; } };
    mountAI();
  };
  const mountAI = () => {
    const el = $("studio");
    if (!window.mountStudio) { el.innerHTML = `<p class="muted">AI Studio isn't available right now.</p>`; return; }
    el.innerHTML = "";
    window.mountStudio(el, {adult: !!D.adult,
      onPitch(p) { if (p.name) D.title = p.name.slice(0, 40); if (p.tagline || p.pitch) D.pitch = String(p.tagline || p.pitch).slice(0, 120); save(); draw(); toast("Pitch added"); },
      async onUse(item) {
        if (D.slides.length >= 10 && !(D.slides.length && !D.slides[D.slides.length - 1].m.length)) { toast("That's 10 slides already."); return; }
        try { const r = await uploadFile(await dataUrlFile(item.src, item.type === "slide" ? "slide.png" : "picture.png"));
          let s = D.slides.find(x => !x.m.length && !x.h && !x.x);
          if (!s) { s = {t: "free", h: "", x: "", m: []}; D.slides.push(s); }
          s.m = [{k: r.key, v: 0}]; s.ai = 1; if (item.type !== "slide") { s.h = s.h || (item.title || "").slice(0, 60); s.x = s.x || (item.body || "").slice(0, 400); }
          save(); draw(); toast("Added to your slides"); }
        catch (e) { toast(e.message); } }});
  };
  draw();
  if (!window.mountStudio) setTimeout(() => window.mountStudio && location.hash === "#/new" && mountAI(), 1500);
});

/* ---------------- wallet and leaders ---------------- */
route("wallet", async () => {
  try { await FP.needAccount("Sign in to get your 1,000 coins a day."); } catch { return; }
  if (!ME) { location.hash = "#/boards"; return; }
  $("app").innerHTML = `<p class="muted">Loading…</p>`;
  let W, L;
  try { [W, L] = await Promise.all([api("/api/market/portfolio"), api("/api/market/leaders")]); } catch (e) { FP.oops(e); return; }
  const w = W.wallet, now = Date.now();
  $("app").innerHTML = `<p><a class="back" href="#/boards">← Boards</a></p><p class="h1">Your wallet</p>
    <p class="lead">1,000 fresh coins every day (unspent ones don't carry over). Coins you win stay in your bank. Coins are just for fun: they can't be bought or cashed out.</p>
    <div class="kpis"><div class="kpi"><b>${coins(w.allowance)}</b><span>left today</span></div><div class="kpi"><b>${coins(w.bank)}</b><span>in the bank</span></div>
      <div class="kpi"><b>${coins(w.holdings)}</b><span>in products</span></div><div class="kpi"><b>${coins(w.netWorth)}</b><span>net worth</span></div>
      <div class="kpi"><b class="${W.weekProfit >= 0 ? "pos" : "neg"}">${W.weekProfit >= 0 ? "+" : ""}${coins(W.weekProfit)}</b><span>profit this week</span></div></div>
    <div class="wgrid"><div>
      <div class="card"><p class="h2">Holdings</p>${W.holdings.length ? `<table class="tbl"><thead><tr><th>Product</th><th>Kind</th><th>In</th><th>Now</th><th>Value</th><th></th></tr></thead><tbody>
        ${W.holdings.map(h => `<tr><td><a href="#/p/${esc(h.post)}"><b>$${esc(h.ticker)}</b></a><br><span class="small">${esc(h.title)}</span></td><td>${h.kind === "fade" ? "Fade" : h.kind === "founder" ? "Founder" : "Long"}</td>
          <td class="mono">${h.price_in}</td><td class="mono">${h.price}${h.change != null ? ` <span class="chg ${h.change > 0 ? "up" : h.change < 0 ? "down" : ""}">${h.change > 0 ? "+" : ""}${h.change}%</span>` : ""}</td><td class="mono">${coins(h.value)}</td>
          <td>${h.sellableAt > now ? `<span class="small" title="Founder shares are locked for 3 days; other trades for 10 minutes">locked ${Math.ceil((h.sellableAt - now) / 6e4) > 90 ? Math.ceil((h.sellableAt - now) / 36e5) + "h" : Math.ceil((h.sellableAt - now) / 6e4) + "m"}</span>` : `<button class="btn ghost dark sm" data-sell="${esc(h.id)}">Sell</button>`}</td></tr>`).join("")}</tbody></table>
        <p class="small">Selling costs a 2% fee, so quick flips don't pay.</p>` : `<p class="muted dark">Nothing yet. Back a product on the boards.</p>`}</div>
      <div class="card"><p class="h2">Tank Index</p><p class="small dark">One buy, spread over the 10 hottest products.</p>
        <form class="trade" id="ix"><input type="number" min="10" value="200" id="ixa" aria-label="Coins"><button class="btn go">Buy the index</button></form><p class="err" id="ixe"></p></div>
      <div class="card"><p class="h2">Tank Bonds ${W.unlocks.bonds ? "" : `<span class="small">unlocks after 14 days (you: ${W.unlocks.days})</span>`}</p><p class="small dark">Park banked coins for 7 days and get 5% more back.</p>
        ${W.unlocks.bonds ? `<form class="trade" id="bd"><input type="number" min="1" value="100" id="bda" aria-label="Coins"><button class="btn go">Buy a bond</button></form><p class="err" id="bde"></p>` : ""}
        ${W.bonds.map(b => `<p class="small dark">${coins(b.coins)} · pays ${coins(b.coins * 1.05)} on ${new Date(b.matures_at).toLocaleDateString()}</p>`).join("")}</div>
      ${W.closed.length ? `<div class="card"><p class="h2">Closed</p>${W.closed.map(h => `<p class="small dark"><b>$${esc(h.ticker)}</b> ${h.kind}: put in ${coins(h.cost)}, got ${coins(h.paid || 0)}</p>`).join("")}</div>` : ""}
    </div><div class="card"><p class="h2">This week's best</p><p class="small dark">Ranked by profit, not by how much you trade. Resets Monday.</p>
      ${L.leaders.length ? `<ol class="lead-l">${L.leaders.map(l => `<li><a href="#/u/${esc(l.username)}">${avatar(l.avatar, 22)} ${esc(l.display || l.username)}</a><b class="${l.profit >= 0 ? "pos" : "neg"}">${l.profit >= 0 ? "+" : ""}${coins(l.profit)}</b></li>`).join("")}</ol>` : `<p class="muted dark">No trades this week yet.</p>`}
      <p class="small dark">Fade (betting a product drops) ${W.unlocks.fade ? "is unlocked." : `unlocks after 7 days (you: ${W.unlocks.days}).`}</p></div></div>`;
  document.querySelectorAll("[data-sell]").forEach(b => b.onclick = async () => {
    b.disabled = true; try { const r = await api("/api/market/sell", {holding: b.dataset.sell}); sfx.coin(); toast(`Sold for ${coins(r.paid)}`); FP.go(); } catch (e) { toast(e.message); b.disabled = false; } });
  $("ix").onsubmit = async e => { e.preventDefault(); try { const r = await api("/api/market/index", {coins: +$("ixa").value}); sfx.coin(); toast(`Bought ${r.bought.length} products`); FP.go(); } catch (err) { $("ixe").textContent = err.message; } };
  if ($("bd")) $("bd").onsubmit = async e => { e.preventDefault(); try { await api("/api/market/bond", {coins: +$("bda").value}); toast("Bond bought"); FP.go(); } catch (err) { $("bde").textContent = err.message; } };
});

/* ---------------- profiles and settings ---------------- */
route("u", async name => {
  $("app").innerHTML = `<p class="muted">Loading…</p>`;
  let r; try { r = await api("/api/users/" + encodeURIComponent(name)); } catch (e) { FP.oops(e); return; }
  const u = r.user;
  $("app").innerHTML = `<p><a class="back" href="#/boards">← Boards</a></p><div class="prof">${avatar(u.avatar, 84)}<div><p class="h1">${esc(u.display)}</p>
    <p class="muted">@${esc(u.username)}${u.role === "admin" ? " · admin" : ""} · joined ${new Date(u.created_at).toLocaleDateString("en-US", {month: "short", year: "numeric"})}</p>${u.bio ? `<p>${esc(u.bio)}</p>` : ""}
    ${r.daily ? `<p class="small" style="color:var(--on-bg-soft)">Fair Price: ${r.daily.played} days played · best ${r.daily.best} · average ${r.daily.average}</p>` : ""}
    ${r.me ? `<a class="btn ghost" href="#/me">Edit profile</a>` : ""}</div></div>
    <p class="h2">Products</p>${r.posts.length ? `<div class="pgrid">${r.posts.map((p, i) => cardHTML({...p, spark: []}, i)).join("")}</div>` : `<p class="muted">Nothing posted yet.</p>`}`;
});
route("me", async () => {
  if (!ME) { try { await FP.needAccount("Sign in to see your account."); } catch { return; } }
  if (!ME) { location.hash = "#/"; return; }
  CONFIG = CONFIG || await api("/api/config").catch(() => ({avatars: []}));
  const adultOn = document.documentElement.dataset.mode === "adult";
  $("app").innerHTML = `<p class="h1">Your account</p><div class="wgrid">
    <form class="card form" id="sf"><p class="h2">Profile</p>
      <label>Name<input name="display" maxlength="30" value="${esc(ME.display)}"></label>
      <label>Bio<input name="bio" maxlength="160" value="${esc(ME.bio)}"></label>
      <p class="lbl">Picture</p><div class="avs">${CONFIG.avatars.map(a => `<button type="button" data-av="${a}" aria-pressed="${a === ME.avatar}">${avatar(a, 40)}</button>`).join("")}</div>
      <label>Email <span class="small">(optional)</span><input name="email" type="email" value="${esc(ME.email)}"></label>
      <p class="err" id="se"></p><button class="btn go">Save</button>
      <p class="small"><a href="#/u/${esc(ME.username)}">See your public profile</a></p></form>
    <div><form class="card form" id="uf"><p class="h2">Username</p><label>@<input name="username" value="${esc(ME.username)}" maxlength="20"></label><p class="err" id="ue"></p><button class="btn ghost dark">Change</button></form>
    <form class="card form" id="pwf"><p class="h2">${ME.hasPassword ? "Change password" : "Add a password"}</p>
      ${ME.hasPassword ? `<label>Current password<input name="oldPassword" type="password" autocomplete="current-password"></label>` : ""}
      <label>New password<input name="password" type="password" minlength="8" autocomplete="new-password"></label><p class="err" id="pwe"></p><button class="btn ghost dark">Save password</button></form>
    <div class="card form"><p class="h2">18+ mode</p>
      ${ME.adult ? `<p class="small dark">Switches to the After Hours look and the 18+ boards: funny adult humour, nothing explicit. The daily game stays the same.</p>
        <label class="check"><input type="checkbox" id="ad" ${adultOn ? "checked" : ""}> 18+ mode on</label>`
      : ME.dobSet ? `<p class="small dark">18+ mode is for people 18 and over.</p>`
      : `<p class="small dark">Enter your date of birth to unlock the 18+ boards. You can only set it once.</p><form id="df" class="trade"><input type="date" name="dob" required max="${new Date().toISOString().slice(0, 10)}"><button class="btn ghost dark">Confirm</button></form><p class="err" id="de"></p>`}</div>
    <div class="card"><button class="btn ghost dark wide" id="out">Sign out</button>${ME.role === "admin" ? `<p class="small"><a href="#/admin">Review reports →</a> · <a href="#/pics">Product pictures →</a></p>` : ""}</div></div></div>`;
  let av = ME.avatar;
  document.querySelectorAll("[data-av]").forEach(b => b.onclick = () => { av = b.dataset.av; document.querySelectorAll("[data-av]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); });
  const form = (id, path, get, method, err) => $(id).onsubmit = async e => { e.preventDefault(); $(err).textContent = "";
    try { const r = await api(path, get(e.target), method); ME = r.me; showAccount(); toast("Saved"); } catch (x) { $(err).textContent = x.message; } };
  form("sf", "/api/auth/me", f => ({display: f.display.value, bio: f.bio.value, email: f.email.value, avatar: av}), "PUT", "se");
  form("uf", "/api/auth/rename", f => ({username: f.username.value}), "POST", "ue");
  form("pwf", "/api/auth/me", f => ({password: f.password.value, oldPassword: f.oldPassword?.value}), "PUT", "pwe");
  if ($("df")) $("df").onsubmit = async e => { e.preventDefault();
    if (!confirm("Your date of birth can't be changed later. Is it right?")) return;
    try { ME = (await api("/api/auth/dob", {dob: e.target.dob.value})).me; toast(ME.adult ? "18+ mode unlocked" : "Saved"); FP.go(); } catch (x) { $("de").textContent = x.message; } };
  if ($("ad")) $("ad").onchange = e => { setMode(e.target.checked); FP.go(); };
  $("out").onclick = async () => { await api("/api/auth/logout", {}).catch(() => {}); store.del(TOKEN); ME = null; setMode(false); showAccount(); toast("Signed out"); location.hash = "#/"; };
});
route("admin", async () => {
  let r; try { r = await api("/api/admin/queue"); } catch (e) { FP.oops(e); return; }
  $("app").innerHTML = `<p class="h1">Reports</p>${r.posts.map(p => `<div class="card adm"><b>$${esc(p.ticker)} ${esc(p.title)}</b> <span class="small">${p.reports} reports · ${esc(p.status)} · @${esc(p.author.username)}</span>
      <p class="small">${esc(p.pitch)}</p><a href="#/p/${esc(p.id)}">Open</a> ${["restore", "hide", "remove"].map(a => `<button class="btn ghost dark sm" data-k="post" data-id="${esc(p.id)}" data-a="${a}">${a}</button>`).join("")}
      <button class="btn ghost dark sm" data-k="account" data-id="${esc(p.author.username)}" data-a="ban">ban @${esc(p.author.username)}</button></div>`).join("") || `<p class="muted">No reported posts.</p>`}
    <p class="h2">Comments</p>${r.comments.map(c => `<div class="card adm"><p>${esc(c.text)}</p><span class="small">@${esc(c.username)} · ${esc(c.status)}</span> ${["restore", "hide", "remove"].map(a => `<button class="btn ghost dark sm" data-k="comment" data-id="${esc(c.id)}" data-a="${a}">${a}</button>`).join("")}</div>`).join("") || `<p class="muted">No reported comments.</p>`}`;
  $("app").onclick = async e => { const b = e.target.closest("button[data-a]"); if (!b || location.hash !== "#/admin") return;
    try { await api(`/api/admin/${b.dataset.k}/${encodeURIComponent(b.dataset.id)}`, {action: b.dataset.a}); toast("Done"); FP.go(); } catch (x) { toast(x.message); } };
});

/* ---------------- product pictures (admin): copy a prompt, make the picture anywhere, upload it ---------------- */
route("pics", async from => {
  $("app").innerHTML = `<p class="muted">Loading…</p>`;
  let r; try { r = await api("/api/admin/pics" + (from ? "?from=" + (+from) : "")); } catch (e) { FP.oops(e); return; }
  const tok = store.get(TOKEN);
  $("app").innerHTML = `<p class="h1">Product pictures</p>
    <p class="lead">Copy a product's prompt, make the picture with any tool, and upload it here: it replaces the AI picture. Keep the same plain grey shop-photo look for real and fake products, so pictures never give the answer away.</p>
    <div class="tabs">${r.days[0].day > 1 ? `<a href="#/pics/${Math.max(1, r.days[0].day - 7)}">← Earlier</a>` : ""}${r.days[r.days.length - 1].day < r.lastDay ? `<a href="#/pics/${r.days[r.days.length - 1].day + 1}">Later →</a>` : ""}</div>
    ${r.days.map(d => `<div class="card picday"><p class="h2">#${d.day} · ${esc(d.date)}${d.day === r.today ? " · today" : d.day < r.today ? " · played" : ""}</p>
      ${d.items.map(it => `<div class="picrow" data-id="${esc(it.id)}"><div class="thumb">${it.has ? `<img alt="" data-src="${esc(it.id)}">` : "<span>none yet</span>"}</div>
        <div class="pinfo"><b>${esc(it.name)}</b> <span class="small">${it.has === "hand" ? "your picture" : it.has === "ai" ? "AI picture" : ""}</span>
          <p class="small prompt">${esc(it.prompt || "")}</p>
          <div class="pbtn"><button class="btn ghost dark sm" data-do="copy">Copy prompt</button>
            <label class="btn go sm">Upload<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-do="up"></label>
            ${it.has ? `<button class="btn ghost dark sm" data-do="del">Remove</button>` : ""}</div></div></div>`).join("")}</div>`).join("")}`;
  document.querySelectorAll("img[data-src]").forEach(async img => {
    try { const res = await fetch(FP.API + "/api/admin/pic/" + img.dataset.src, {headers: {authorization: "Bearer " + tok}}); if (res.ok) img.src = URL.createObjectURL(await res.blob()); } catch {}
  });
  $("app").onclick = async e => {
    const b = e.target.closest("[data-do]"); if (!b || !location.hash.startsWith("#/pics")) return;
    const row = b.closest(".picrow"), id = row.dataset.id;
    if (b.dataset.do === "copy") { navigator.clipboard?.writeText(row.querySelector(".prompt").textContent).then(() => toast("Prompt copied")); }
    if (b.dataset.do === "del" && confirm("Remove this picture? The AI will draw a new one when it's needed.")) { try { await api("/api/admin/pic/" + id, undefined, "DELETE"); FP.go(); } catch (x) { toast(x.message); } }
  };
  $("app").onchange = async e => {
    const f = e.target.files?.[0]; if (!f) return;
    const id = e.target.closest(".picrow").dataset.id;
    try { const fd = new FormData(); fd.append("file", await prepare(f), "pic"); await api("/api/admin/pic/" + id, fd, "PUT"); toast("Picture saved"); FP.go(); }
    catch (x) { toast(x.message); }
  };
});

loadMe();
}
