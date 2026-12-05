/* Fair Price AI Studio: the AI helpers a player uses while making a post.
   Self-contained module with its own styles. Load it after js/app.js with
   <script type="module" src="ai-studio.js"></script>; it sets window.mountStudio, and the post composer calls:

     mountStudio(el, {
       adult: false,                        // true on the 18+ boards (After Hours theme, extra styles);
                                            // defaults to FP.store.get("fair-price-mode") === "adult"
       onUse(item) {}                       // a picture or slide the player wants in their post:
                                            // {type: "image" | "slide", src: dataURL, title?, body?}
       onPitch(p) {}                        // {name, tagline, pitch} to fill the post's text fields
     });

   Inside the game it talks to the server through window.FP.api (player id and sign-in token included).
   On its own, pass {api: "<worker url>", player: () => id} instead.
   Three tabs: Pitch and slides, Product photo, Joke app. Pictures and words come from /api/ai/*;
   slides and app mockups are drawn here on a canvas, so the text on them is always spelled right. */

const CSS = `
.fps{--bg:#2343D9;--accent:#FFD21F;--card:#FFFDF6;--ink:#141414;--muted:#4A4A4A;--red:#E0352A;--green:#17A05D;--line:#d8d3c4;
  font:16px/1.45 Archivo,system-ui,sans-serif;color:var(--ink)}
.fps.adult{--bg:#0B0B0D;--accent:#FF2D3D;--card:#1C1517;--ink:#F4EDE4;--muted:#b9aca4;--line:#3A2A2E}
.fps *{box-sizing:border-box}
.fps .box{background:var(--card);border-radius:18px;padding:18px;box-shadow:0 6px 0 rgba(0,0,0,.25)}
.fps.adult .box{border:1px solid var(--line)}
.fps .tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.fps .tab{border:3px solid var(--ink);background:transparent;color:var(--ink);border-radius:999px;padding:8px 16px;font-weight:700;cursor:pointer}
.fps .tab[aria-selected=true]{background:var(--accent);color:#141414;border-color:#141414}
.fps label{display:block;font-weight:700;font-size:14px;margin:12px 0 4px}
.fps input,.fps textarea,.fps select{width:100%;font:inherit;padding:10px 12px;border-radius:12px;border:2px solid var(--line);background:rgba(255,255,255,.06);color:var(--ink)}
.fps textarea{min-height:96px;resize:vertical}
.fps .row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.fps .go{margin-top:14px;min-height:48px;border:3px solid #141414;border-radius:14px;background:var(--accent);color:#141414;font-weight:800;font-size:17px;padding:0 20px;cursor:pointer;box-shadow:0 5px 0 #141414}
.fps .go:active{transform:translateY(3px);box-shadow:0 2px 0 #141414}
.fps .go[disabled]{opacity:.5;cursor:wait}
.fps .small{font-size:13px;color:var(--muted)}
.fps .err{color:var(--red);font-weight:700;min-height:1.4em;margin:8px 0 0}
.fps .chips{display:flex;flex-wrap:wrap;gap:8px}
.fps .chip{border:2px solid var(--line);border-radius:12px;padding:8px 10px;cursor:pointer;background:transparent;color:var(--ink);text-align:left;max-width:200px}
.fps .chip b{display:block;font-size:14px}.fps .chip span{font-size:12px;color:var(--muted)}
.fps .chip[aria-pressed=true]{border-color:var(--accent);box-shadow:inset 0 0 0 2px var(--accent)}
.fps .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin-top:16px}
.fps .card{border:2px solid var(--line);border-radius:14px;overflow:hidden;background:rgba(0,0,0,.03)}
.fps .card img,.fps .card canvas{display:block;width:100%;height:auto;background:#eee}
.fps .card .acts{display:flex;gap:6px;padding:8px;flex-wrap:wrap}
.fps .mini{border:2px solid var(--ink);border-radius:999px;background:transparent;color:var(--ink);font-weight:700;font-size:13px;padding:4px 12px;cursor:pointer}
.fps .mini.y{background:var(--accent);color:#141414;border-color:#141414}
.fps .out{margin-top:16px;padding-top:14px;border-top:2px dashed var(--line)}
.fps .out h3{font:22px/1.15 "Archivo Black",sans-serif;margin:0 0 4px}
.fps .left{float:right;font-size:13px;color:var(--muted);margin-top:10px}
.fps .thumb{width:72px;height:72px;object-fit:cover;border-radius:10px;border:2px solid var(--line);vertical-align:middle;margin-left:8px}
.fps .engine{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;margin:0 0 14px}
.fps .engine .chip{max-width:none}.fps .chip[disabled]{opacity:.55;cursor:not-allowed}
.fps .prog{position:relative;height:28px;border-radius:999px;border:2px solid var(--line);overflow:hidden;margin:0 0 12px}
.fps .prog i{position:absolute;inset:0 auto 0 0;background:var(--accent);opacity:.6;transition:width .3s}
.fps .prog span{position:relative;display:block;text-align:center;font:700 13px/24px Archivo,sans-serif}
.fps .busy{display:inline-block;width:16px;height:16px;border:3px solid currentColor;border-right-color:transparent;border-radius:50%;animation:fpsspin .8s linear infinite;vertical-align:-3px;margin-right:6px}
@keyframes fpsspin{to{transform:rotate(1turn)}}
`;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

export function mountStudio(root, opts) {
  const FP = window.FP;
  const o = {adult: !!FP?.store && FP.store.get("fair-price-mode") === "adult", onUse: () => {}, onPitch: () => {}, ...opts};
  if (!document.getElementById("fps-css")) {
    const st = document.createElement("style"); st.id = "fps-css"; st.textContent = CSS; document.head.append(st);
  }
  root.classList.add("fps");
  root.classList.toggle("adult", !!o.adult);
  const S = {tab: "pitch", presets: [], tones: [], left: null, style: "studio", ref: null, pitch: null, app: null, busy: false,
    engine: lsGet(ENGINE) === "local" ? "local" : "server", local: null, prog: null};
  const here = path => new URL(path, import.meta.url).href;
  let L = null, P = null;   // ai-local.js and js/ai-prompts.js, loaded only when "my computer" is picked
  async function localMods() { [L, P] = await Promise.all([L || import(here("./ai-local.js")), P || import(here("./js/ai-prompts.js"))]); }
  const onProg = (pct, msg) => { S.prog = {pct, msg}; const b = root.querySelector(".prog"); if (b) { b.querySelector("i").style.width = Math.round(pct * 100) + "%"; b.querySelector("span").textContent = msg; } else draw(); };

  async function call(path, body) {
    if (FP?.api && !o.api) {
      await FP.ensurePlayer();
      const j = await FP.api(path, body && {...body, adult: !!o.adult});
      if (j.left) S.left = j.left;
      return j;
    }
    const headers = {"content-type": "application/json"};
    const id = o.player && o.player();
    if (id) headers["x-player"] = id;
    const r = await fetch(o.api + path, {method: body ? "POST" : "GET", headers, body: body && JSON.stringify({...body, adult: !!o.adult})});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Something went wrong (${r.status})`);
    if (j.left) S.left = j.left;
    return j;
  }

  async function load() {
    try {
      const c = await call(`/api/ai/config${o.adult ? "?adult=1" : ""}`);
      S.presets = c.presets; S.tones = c.tones; S.left = c.remaining; S.suffix = c.suffix || "";
    } catch (e) { S.loadErr = e.message; }
    await localMods().then(() => L.detectLocal()).then(r => { S.local = r; }).catch(() => { S.local = {ok: false, why: "Couldn't load the local AI."}; });
    if (S.engine === "local" && !S.local?.ok) S.engine = "server";
    draw();
  }

  const leftText = () => S.engine === "local" ? "On your computer · no limits" : S.left ? `${S.left.text} writing · ${S.left.image} pictures left today` : "";
  function engineBar() {
    const lo = S.local, size = L ? `${L.LOCAL_SIZES.text} GB for writing, ${L.LOCAL_SIZES.image} GB for pictures` : "a few GB";
    return `<div class="engine" role="radiogroup" aria-label="Where the AI runs">
      <button class="chip" role="radio" aria-pressed="${S.engine === "server"}" aria-checked="${S.engine === "server"}" data-engine="server"><b>Fair Price AI</b><span>Works on any device · a few uses a day</span></button>
      <button class="chip" role="radio" aria-pressed="${S.engine === "local"}" aria-checked="${S.engine === "local"}" data-engine="local" ${lo?.ok ? "" : "disabled"}><b>My computer (free, unlimited)</b><span>${lo?.ok ? `Gemma + SD-Turbo in your browser · downloads ${esc(size)} once` : esc(lo?.why || "Checking…")}</span></button>
    </div>${S.engine === "local" && lo?.weak ? `<p class="small">${esc(lo.why)}</p>` : ""}
    ${S.prog && S.busy ? `<div class="prog"><i style="width:${Math.round(S.prog.pct * 100)}%"></i><span>${esc(S.prog.msg)}</span></div>` : ""}`;
  }

  function draw() {
    root.innerHTML = `<div class="box">
      ${engineBar()}
      <span class="left">${esc(leftText())}</span>
      <div class="tabs" role="tablist">
        ${[["pitch", "Pitch & slides"], ["photo", "Product photo"], ["app", "Joke app"]].map(([k, l]) =>
          `<button class="tab" role="tab" aria-selected="${S.tab === k}" data-tab="${k}">${l}</button>`).join("")}
      </div>
      ${S.loadErr ? `<p class="err">${esc(S.loadErr)}</p>` : ""}
      <div id="fps-body">${S.tab === "pitch" ? pitchForm() : S.tab === "photo" ? photoForm() : appForm()}</div>
    </div>`;
    root.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { S.tab = b.dataset.tab; draw(); });
    root.querySelectorAll("[data-engine]").forEach(b => b.onclick = () => { if (S.busy) return; keep(); S.engine = b.dataset.engine; lsSet(ENGINE, S.engine); S.err = ""; draw(); });
    wire();
  }

  /* ---------- Pitch & slides ---------- */
  function pitchForm() {
    const p = S.pitch;
    return `<p class="small">Write your idea badly. The AI keeps your jokes, tightens the words and plans the slides.</p>
      <div class="row">
        <div><label for="fps-name">Product name</label><input id="fps-name" maxlength="60" value="${esc(S.f?.name)}" placeholder="The Self-Aware Toaster"></div>
        <div><label for="fps-price">Price</label><input id="fps-price" maxlength="20" value="${esc(S.f?.price)}" placeholder="$49.99"></div>
      </div>
      <label for="fps-pitch">Your rough pitch</label>
      <textarea id="fps-pitch" maxlength="1500" placeholder="It's a toaster that judges your bread choices...">${esc(S.f?.pitch)}</textarea>
      <div class="row">
        <div><label for="fps-tone">Tone</label><select id="fps-tone">${S.tones.map(t => `<option ${S.f?.tone === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
        <div><label for="fps-n">Slides</label><select id="fps-n">${[3, 4, 5, 6, 8].map(n => `<option ${+(S.f?.n || 5) === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      </div>
      <button class="go" id="fps-run">${S.busy ? '<i class="busy"></i>Polishing…' : "Polish my pitch"}</button>
      <p class="err" id="fps-err">${esc(S.err)}</p>
      ${p ? `<div class="out">
        <h3>${esc(p.name)}</h3><p><b>${esc(p.tagline)}</b></p><p>${esc(p.pitch)}</p>
        <button class="mini y" id="fps-usepitch">Use this text</button>
        <button class="mini" id="fps-allpics">Make all slide pictures</button>
        <div class="grid">${p.slides.map((s, i) => `<div class="card"><canvas data-slide="${i}" width="1080" height="1350"></canvas>
          <div class="acts"><button class="mini" data-pic="${i}">${s.img ? "New picture" : "Make picture"}</button>
          <button class="mini y" data-use="${i}">Use slide</button><button class="mini" data-dl="${i}">Download</button></div></div>`).join("")}</div>
      </div>` : ""}`;
  }

  /* ---------- Product photo ---------- */
  function photoForm() {
    return `<p class="small">Pick a style and say what the product is. Add a photo of something you made and the AI restages it.</p>
      <label>Style</label>
      <div class="chips">${S.presets.filter(p => !p.hidden).map(p => `<button class="chip" aria-pressed="${S.style === p.id}" data-style="${p.id}"><b>${esc(p.label)}</b><span>${esc(p.hint)}</span></button>`).join("")}</div>
      <label for="fps-subj">What is it?</label>
      <input id="fps-subj" maxlength="300" value="${esc(S.f?.subj)}" placeholder="a solar-powered umbrella for indoor use">
      <label for="fps-extra">Anything else? <span class="small">(optional)</span></label>
      <input id="fps-extra" maxlength="200" value="${esc(S.f?.extra)}" placeholder="pastel colours, seen from above">
      ${S.engine === "local" ? `<p class="small">Restaging your own photo needs Fair Price AI. On your computer, pictures are made from the description (512×512).</p>` : `<label for="fps-file">Your own photo <span class="small">(optional)</span></label>
      <input id="fps-file" type="file" accept="image/png,image/jpeg,image/webp">${S.ref ? `<img class="thumb" src="${S.ref}" alt="Your photo">` : ""}`}
      <br><button class="go" id="fps-run">${S.busy ? '<i class="busy"></i>Shooting…' : "Make picture"}</button>
      <p class="err" id="fps-err">${esc(S.err)}</p>
      <div class="grid">${(S.shots || []).map((s, i) => `<div class="card"><img src="${s.src}" alt="${esc(s.alt)}">
        <div class="acts"><button class="mini y" data-useimg="${i}">Use picture</button><a class="mini" download="fair-price-${i + 1}.png" href="${s.src}">Download</a></div></div>`).join("")}</div>`;
  }

  /* ---------- Joke app ---------- */
  function appForm() {
    const a = S.app;
    return `<p class="small">Describe a ridiculous app. You get a believable store listing on the parody "App Shelf", drawn as slides.</p>
      <label for="fps-idea">App idea</label>
      <textarea id="fps-idea" maxlength="600" placeholder="${o.adult ? "A dating app that only matches people by how they load the dishwasher" : "An app that tells you which houseplant is silently judging you"}">${esc(S.f?.idea)}</textarea>
      <button class="go" id="fps-run">${S.busy ? '<i class="busy"></i>Publishing…' : "Make the listing"}</button>
      <p class="err" id="fps-err">${esc(S.err)}</p>
      ${a ? `<div class="out"><button class="mini" id="fps-apppics">Make icon + screen art with AI (4 pictures)</button>
        <div class="grid">${["listing", 0, 1, 2].map(k => `<div class="card"><canvas data-app="${k}" width="1080" height="1350"></canvas>
          <div class="acts"><button class="mini y" data-useapp="${k}">Use slide</button><button class="mini" data-dlapp="${k}">Download</button></div></div>`).join("")}</div></div>` : ""}`;
  }

  /* ---------- events ---------- */
  const FIELDS = {name: "fps-name", price: "fps-price", pitch: "fps-pitch", tone: "fps-tone", n: "fps-n", subj: "fps-subj", extra: "fps-extra", idea: "fps-idea"};
  function keep() {   // remember what's typed before the form is redrawn
    S.f ||= {};
    for (const [k, id] of Object.entries(FIELDS)) { const el = root.querySelector("#" + id); if (el) S.f[k] = el.value; }
  }
  async function busy(fn) {
    if (S.busy) return;
    keep(); S.busy = true; S.err = ""; S.prog = null; draw();
    try { await fn(); } catch (e) { S.err = e.message; }
    S.busy = false; S.prog = null; draw();
  }

  function wire() {
    const run = root.querySelector("#fps-run");
    if (S.tab === "pitch") {
      run.onclick = () => busy(async () => {
        const p = await doPitch({name: S.f.name, price: S.f.price, pitch: S.f.pitch, tone: S.f.tone, slides: +S.f.n});
        S.pitch = {...p, price: S.f.price};
      });
      if (S.pitch) {
        S.pitch.slides.forEach((_, i) => paintSlide(i));
        root.querySelector("#fps-usepitch").onclick = () => o.onPitch({name: S.pitch.name, tagline: S.pitch.tagline, pitch: S.pitch.pitch});
        root.querySelector("#fps-allpics").onclick = () => busy(async () => {
          for (let i = 0; i < S.pitch.slides.length; i++) if (!S.pitch.slides[i].img) await slidePic(i);
        });
        root.querySelectorAll("[data-pic]").forEach(b => b.onclick = () => busy(() => slidePic(+b.dataset.pic)));
        root.querySelectorAll("[data-use]").forEach(b => b.onclick = () => { const s = S.pitch.slides[+b.dataset.use];
          o.onUse({type: "slide", src: canvasOf("slide", b.dataset.use).toDataURL("image/png"), title: s.title, body: s.body}); });
        root.querySelectorAll("[data-dl]").forEach(b => b.onclick = () => download(canvasOf("slide", b.dataset.dl), `slide-${+b.dataset.dl + 1}.png`));
      }
    } else if (S.tab === "photo") {
      root.querySelectorAll("[data-style]").forEach(b => b.onclick = () => { keep(); S.style = b.dataset.style; draw(); });
      const file = root.querySelector("#fps-file");
      if (file) file.onchange = async e => { keep(); const f = e.target.files[0]; S.ref = f ? await shrink(f, 500) : null; draw(); };
      run.onclick = () => busy(async () => {
        const src = await doImage(S.style, S.f.subj, S.f.extra, S.engine === "local" ? null : S.ref);
        (S.shots ||= []).unshift({src, alt: S.f.subj || "Your product"});
      });
      root.querySelectorAll("[data-useimg]").forEach(b => b.onclick = () => o.onUse({type: "image", src: S.shots[+b.dataset.useimg].src}));
    } else {
      run.onclick = () => busy(async () => { S.app = await doApp(S.f.idea); S.app.art = {}; });
      if (S.app) {
        paintApp();
        root.querySelector("#fps-apppics").onclick = () => busy(async () => {
          const a = S.app;
          a.art.icon = await loadImg(await doImage("app_icon", `${a.name}: ${a.icon}`));
          for (let i = 0; i < a.screens.length; i++)
            a.art[i] = await loadImg(await doImage("app_screen", `${a.name}, screen showing ${a.screens[i].picture}`));
        });
        root.querySelectorAll("[data-useapp]").forEach(b => b.onclick = () => o.onUse({type: "slide", src: canvasOf("app", b.dataset.useapp).toDataURL("image/png"), title: S.app.name}));
        root.querySelectorAll("[data-dlapp]").forEach(b => b.onclick = () => download(canvasOf("app", b.dataset.dlapp), `${S.app.name || "app"}-${b.dataset.dlapp}.png`));
      }
    }
  }

  async function slidePic(i) {
    const s = S.pitch.slides[i];
    s.img = await loadImg(await doImage(s.style, `${S.pitch.name}: ${s.picture}`));
  }

  /* ---------- one front door for both engines ---------- */
  async function localGuard(text) {
    await localMods();
    const why = P.wordCheck(text, !!o.adult);
    if (why) throw new Error(why);
  }
  async function doPitch(b) {
    if (S.engine !== "local") return call("/api/ai/pitch", b);
    await localGuard(`${b.name}\n${b.pitch}`);
    const n = Math.min(8, Math.max(3, b.slides || 5)), tone = P.TONES.includes(b.tone) ? b.tone : "shopping-channel";
    const d = await L.localText({system: P.pitchSystem(tone, n, !!o.adult) + "\n" + P.PITCH_SHAPE, user: P.pitchUser(b.name, b.price, b.pitch), maxTokens: 1200, onProgress: onProg});
    const c = (v, m) => String(v ?? "").trim().slice(0, m);
    const out = {name: c(d.name, 60), tagline: c(d.tagline, 120), pitch: c(d.pitch, 400),
      slides: (Array.isArray(d.slides) ? d.slides : []).slice(0, n).map(x => ({title: c(x.title, 80), body: c(x.body, 300), picture: c(x.picture, 300), style: P.STYLES.includes(x.style) ? x.style : "studio"}))};
    if (!out.slides.length) throw new Error("Gemma didn't plan any slides. Try again.");
    await localGuard([out.name, out.tagline, out.pitch, ...out.slides.map(x => x.title + " " + x.body)].join("\n"));
    return out;
  }
  async function doApp(idea) {
    if (S.engine !== "local") return call("/api/ai/app", {idea});
    await localGuard(idea);
    const d = await L.localText({system: P.appSystem(!!o.adult) + "\n" + P.APP_SHAPE, user: `App idea: ${idea}`, maxTokens: 900, onProgress: onProg});
    const c = (v, m) => String(v ?? "").trim().slice(0, m), hex = x => /^#[0-9a-f]{6}$/i.test(x) ? x : null;
    const a = {
      name: c(d.name, 30) || "Untitled", developer: c(d.developer, 40), subtitle: c(d.subtitle, 40), category: c(d.category, 24) || "Lifestyle",
      age: o.adult ? "17+" : (["4+", "9+", "12+", "17+"].includes(d.age) ? d.age : "12+"),
      rating: Math.min(5, Math.max(1, Math.round((+d.rating || 4.6) * 10) / 10)), ratings: c(d.ratings, 10) || "1.2K", price: c(d.price, 10) || "Free",
      colors: (Array.isArray(d.colors) ? d.colors.map(hex).filter(Boolean) : []).concat(o.adult ? ["#FF2D3D", "#0B0B0D"] : ["#2343D9", "#FFD21F"]).slice(0, 2),
      icon: c(d.icon, 120),
      screens: (Array.isArray(d.screens) ? d.screens : []).slice(0, 3).map(x => ({headline: c(x.headline, 60), picture: c(x.picture, 300)})),
      reviews: (Array.isArray(d.reviews) ? d.reviews : []).slice(0, 2).map(v => ({user: c(v.user, 24), stars: Math.min(5, Math.max(1, Math.round(+v.stars || 5))), title: c(v.title, 50), text: c(v.text, 240)})),
      whatsNew: c(d.whatsNew, 160),
    };
    while (a.screens.length < 3) a.screens.push({headline: a.subtitle || a.name, picture: a.icon});
    await localGuard([a.name, a.subtitle, a.whatsNew, ...a.screens.map(x => x.headline), ...a.reviews.map(v => v.title + " " + v.text)].join("\n"));
    return a;
  }
  // Returns a data: URL.
  async function doImage(preset, subject, extra = "", ref = null) {
    if (S.engine !== "local") return (await call("/api/ai/image", {preset, subject, extra, ref})).image;
    await localGuard(`${subject}\n${extra}`);
    const p = S.presets.find(x => x.id === preset) || S.presets.find(x => x.id === "studio");
    const prompt = [p ? p.template.replace("{subject}", subject) : subject, extra, S.suffix].filter(Boolean).join(" ");
    return L.localImage({prompt, onProgress: onProg});
  }
  const canvasOf = (kind, k) => root.querySelector(`canvas[data-${kind}="${k}"]`);

  /* ---------- drawing ---------- */
  const T = () => o.adult
    ? {bg: "#0B0B0D", card: "#1C1517", ink: "#F4EDE4", muted: "#b9aca4", accent: "#FF2D3D", dot: "rgba(255,45,61,.16)"}
    : {bg: "#2343D9", card: "#FFFDF6", ink: "#141414", muted: "#4A4A4A", accent: "#FFD21F", dot: "rgba(0,0,0,.28)"};

  function pegboard(c, t) {
    const g = c.getContext("2d");
    g.fillStyle = t.bg; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = t.dot;
    for (let y = 24; y < c.height; y += 48) for (let x = 24; x < c.width; x += 48) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
    return g;
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
  function wrap(g, text, x, y, maxW, lh, maxLines = 6) {
    const words = String(text || "").split(/\s+/); let line = "", n = 0;
    for (const w of words) {
      const t = line ? line + " " + w : w;
      if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y); y += lh; line = w; if (++n >= maxLines - 1) break; }
      else line = t;
    }
    if (line) g.fillText(line, x, y);
    return y + lh;
  }
  function cover(g, img, x, y, w, h) {
    const s = Math.max(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s;
    g.save(); g.clip(); g.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); g.restore();
  }

  // A pitch slide: a hang-tag card on the pegboard with the picture on top and words below.
  function paintSlide(i) {
    const c = canvasOf("slide", i); if (!c) return;
    const s = S.pitch.slides[i], t = T(), g = pegboard(c, t);
    g.save(); g.translate(540, 700); g.rotate((i % 2 ? 1 : -1) * 0.015); g.translate(-540, -700);
    g.fillStyle = "rgba(0,0,0,.25)"; rr(g, 90, 128, 900, 1150, 36); g.fill();
    g.fillStyle = t.card; rr(g, 90, 120, 900, 1150, 36); g.fill();
    g.fillStyle = t.bg; g.beginPath(); g.arc(540, 160, 16, 0, 7); g.fill();
    g.strokeStyle = t.ink; g.lineWidth = 6; g.beginPath(); g.moveTo(540, 144); g.lineTo(540, 40); g.stroke();
    rr(g, 140, 200, 800, 620, 24);
    if (s.img) cover(g, s.img, 140, 200, 800, 620);
    else { g.fillStyle = o.adult ? "#2a1f22" : "#ece7da"; g.fill(); g.fillStyle = t.muted; g.font = "600 30px Archivo, sans-serif"; g.textAlign = "center"; g.fillText("Picture goes here", 540, 520); g.textAlign = "left"; }
    g.fillStyle = t.ink; g.font = '64px "Archivo Black", sans-serif';
    let y = wrap(g, s.title, 140, 900, 800, 70, 2);
    g.fillStyle = t.muted; g.font = "500 38px Archivo, sans-serif";
    wrap(g, s.body, 140, y + 6, 800, 50, 5);
    g.restore();
    // price-gun sticker on the last slide
    if (i === S.pitch.slides.length - 1 && S.pitch.price) {
      g.save(); g.translate(860, 1180); g.rotate(-0.07);
      g.fillStyle = t.accent; rr(g, -150, -60, 300, 120, 12); g.fill();
      g.fillStyle = "#141414"; g.font = 'bold 60px "Space Mono", monospace'; g.textAlign = "center"; g.fillText(S.pitch.price, 0, 20);
      g.restore();
    }
    g.fillStyle = "rgba(255,255,255,.7)"; g.font = "600 26px Archivo, sans-serif"; g.fillText(`${S.pitch.name} · ${i + 1}/${S.pitch.slides.length}`, 90, 1325);
  }

  // Joke app: a store listing plus three phone screenshots. "App Shelf" is our own parody store:
  // no real store's name, logo or layout trademarks.
  function paintApp() {
    const a = S.app, t = T(), [c1, c2] = a.colors;
    const icon = (g, x, y, size) => {
      rr(g, x, y, size, size, size * 0.23);
      if (a.art.icon) cover(g, a.art.icon, x, y, size, size);
      else {
        const gr = g.createLinearGradient(x, y, x + size, y + size); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
        g.fillStyle = gr; g.fill();
        g.fillStyle = "#fff"; g.font = `${size * 0.5}px "Archivo Black", sans-serif`; g.textAlign = "center";
        g.fillText((a.name || "?")[0].toUpperCase(), x + size / 2, y + size * 0.68); g.textAlign = "left";
      }
    };
    const stars = (g, x, y, n, size) => { g.font = `${size}px sans-serif`; for (let k = 0; k < 5; k++) { g.fillStyle = k < Math.round(n) ? "#f5a623" : "rgba(128,128,128,.4)"; g.fillText("★", x + k * size, y); } };
    // listing
    { const c = canvasOf("app", "listing"); if (c) {
      const g = pegboard(c, t);
      g.fillStyle = t.card; rr(g, 60, 60, 960, 1230, 40); g.fill();
      g.fillStyle = t.muted; g.font = "700 28px Archivo, sans-serif"; g.fillText("APP SHELF", 110, 130);
      icon(g, 110, 170, 230);
      g.fillStyle = t.ink; g.font = '56px "Archivo Black", sans-serif'; wrap(g, a.name, 370, 230, 600, 60, 2);
      g.fillStyle = t.muted; g.font = "500 32px Archivo, sans-serif"; g.fillText(a.subtitle, 370, 340, 600); g.fillText(a.developer, 370, 385, 600);
      g.fillStyle = "#1e7cf2"; rr(g, 370, 410, 200, 64, 32); g.fill();
      g.fillStyle = "#fff"; g.font = "800 32px Archivo, sans-serif"; g.textAlign = "center"; g.fillText(a.price === "Free" ? "GET" : a.price, 470, 454); g.textAlign = "left";
      // stats row
      g.strokeStyle = "rgba(128,128,128,.35)"; g.lineWidth = 2; g.beginPath(); g.moveTo(110, 520); g.lineTo(970, 520); g.stroke();
      const stat = (x, top, mid, sub) => { g.textAlign = "center"; g.fillStyle = t.muted; g.font = "600 22px Archivo, sans-serif"; g.fillText(top, x, 565);
        g.fillStyle = t.ink; g.font = '40px "Archivo Black", sans-serif'; g.fillText(mid, x, 620); g.fillStyle = t.muted; g.font = "500 22px Archivo, sans-serif"; g.fillText(sub, x, 655); g.textAlign = "left"; };
      stat(230, `${a.ratings} RATINGS`, a.rating.toFixed(1), "★★★★★".slice(0, Math.round(a.rating)));
      stat(540, "AGE", a.age, "Years old");
      stat(850, "CATEGORY", "#1", a.category.slice(0, 16));
      // mini screenshots
      [0, 1, 2].forEach(k => { const x = 110 + k * 295, y = 700; g.fillStyle = k % 2 ? c2 : c1; rr(g, x, y, 270, 330, 24); g.fill();
        if (a.art[k]) { rr(g, x, y, 270, 330, 24); cover(g, a.art[k], x, y, 270, 330); }
        g.fillStyle = "#fff"; g.font = "800 22px Archivo, sans-serif"; rr(g, x, y, 270, 330, 24); g.save(); g.clip(); g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(x, y + 260, 270, 70); g.fillStyle = "#fff"; g.fillText((a.screens[k]?.headline || "").slice(0, 22), x + 14, y + 302); g.restore(); });
      // review
      const v = a.reviews[0];
      if (v) { g.fillStyle = o.adult ? "#2a1f22" : "#f1ede1"; rr(g, 110, 1060, 860, 190, 24); g.fill();
        g.fillStyle = t.ink; g.font = "800 30px Archivo, sans-serif"; g.fillText(v.title, 140, 1110, 600); stars(g, 760, 1110, v.stars, 32);
        g.fillStyle = t.muted; g.font = "500 26px Archivo, sans-serif"; wrap(g, `“${v.text}” — ${v.user}`, 140, 1155, 800, 34, 3); }
    } }
    // phone screenshots
    a.screens.forEach((s, k) => { const c = canvasOf("app", k); if (!c) return;
      const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 1080, 1350);
      gr.addColorStop(0, k % 2 ? c2 : c1); gr.addColorStop(1, k % 2 ? c1 : c2); g.fillStyle = gr; g.fillRect(0, 0, 1080, 1350);
      g.fillStyle = "#fff"; g.font = '64px "Archivo Black", sans-serif'; g.textAlign = "center"; wrap(g, s.headline, 540, 130, 940, 72, 2); g.textAlign = "left";
      // generic phone: rounded body, thin bezel, small speaker pill (no real phone maker's design)
      g.fillStyle = "#111"; rr(g, 250, 250, 580, 1180, 80); g.fill();
      rr(g, 268, 268, 544, 1144, 64); g.fillStyle = "#fafafa"; g.fill();
      if (a.art[k]) { rr(g, 268, 268, 544, 1144, 64); cover(g, a.art[k], 268, 268, 544, 1144); }
      else { g.save(); rr(g, 268, 268, 544, 1144, 64); g.clip();
        g.fillStyle = c1; g.fillRect(268, 268, 544, 170); g.fillStyle = "#fff"; g.font = "800 34px Archivo, sans-serif"; g.fillText(a.name, 300, 400, 480);
        g.fillStyle = "#e9e9ee"; for (let r = 0; r < 4; r++) { rr(g, 296, 470 + r * 150, 488, 120, 20); g.fill(); }
        g.fillStyle = "#555"; g.font = "500 24px Archivo, sans-serif"; wrap(g, s.picture, 320, 515, 440, 30, 3); g.restore(); }
      g.fillStyle = "#111"; rr(g, 480, 290, 120, 30, 15); g.fill();
    });
  }

  load();
  return {setAdult(v) { o.adult = !!v; root.classList.toggle("adult", o.adult); load(); }};
}

/* ---------- small helpers ---------- */
const ENGINE = "fair-price-ai-engine";
function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
function loadImg(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("Couldn't load the picture")); i.src = src; }); }
// The image model takes reference photos under 512x512, so photos are shrunk in the browser before upload.
async function shrink(file, max) {
  const img = await loadImg(URL.createObjectURL(file));
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}
function download(canvas, name) { const a = document.createElement("a"); a.href = canvas.toDataURL("image/png"); a.download = name; a.click(); }

window.mountStudio = mountStudio;
