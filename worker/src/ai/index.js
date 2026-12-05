/* AI tools for players: pitch polish, slide writer, product pictures and joke-app mockups.

   GET  /api/ai/config   picture styles, what's switched on, and how many uses this player has left today
   POST /api/ai/pitch    {name, pitch, price?, slides?, tone?, adult?}   -> polished pitch + slide plan
   POST /api/ai/app      {idea, adult?}                                   -> a parody app-store listing (text only)
   POST /api/ai/image    {preset, subject, extra?, ref?, adult?}          -> one picture as a data: URL
                          ref = optional data: URL of the player's own product photo (the page shrinks it to 512px)

   Every request needs a player (X-Player header), is checked by the content filter first, and counts
   against three daily limits: per player, per network (salted IP hash) and a whole-game neuron budget
   that keeps Workers AI inside its free 10,000 neurons a day unless AI_DAILY_NEURONS is raised. */
import { runText, runImage } from "./providers.js";
import { moderate, Blocked, GUARD_NEURONS } from "./moderation.js";
import { presetFor, presetList, SAFE_SUFFIX, ADULT_SUFFIX } from "./presets.js";

const TONES = ["shopping-channel", "startup", "luxury", "deadpan", "conspiracy", "nature-documentary"];

/* deps come from the main router so this file works with any version of it:
   {player(req, env) -> id, json(body, status), HttpError, readBody(req), dayNum(),
    account?(req, env, required) -> signed-in row {id, adult} or null}
   When account is passed, a signed-in player's limits follow their account and the 18+ mode
   comes from the account's adult flag instead of the page. */
export async function aiRoute(req, env, path, deps) {
  const m = req.method;
  if (m === "GET" && path === "/api/ai/config") return config(req, env, deps);
  if (m === "POST" && path === "/api/ai/pitch") return guarded(req, env, deps, "text", pitch);
  if (m === "POST" && path === "/api/ai/app") return guarded(req, env, deps, "text", app);
  if (m === "POST" && path === "/api/ai/image") return guarded(req, env, deps, "image", image);
  return null;
}

/* ---------------- limits ---------------- */
const lim = env => ({
  text: +(env.AI_TEXT_PER_DAY || 12),
  image: +(env.AI_IMAGES_PER_DAY || 8),
  perIp: +(env.AI_IP_MULTIPLIER || 3),        // a network gets this many players' worth
  neurons: +(env.AI_DAILY_NEURONS || 9000),
  strikes: +(env.AI_STRIKES_PER_DAY || 5),    // filter hits before AI is off for that player until tomorrow
});

async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function who(req, env, deps) {
  const acct = deps.account ? await deps.account(req, env, false) : null;
  const id = acct ? "acct:" + acct.id : await deps.player(req, env);
  const day = deps.dayNum();
  const ip = await sha(`${env.IP_SALT || "dev"}|ai|${day}|${req.headers.get("cf-connecting-ip") || "local"}`);
  return {id, day, ip: "ip:" + ip.slice(0, 32), adult: acct ? acct.adult === 1 : null};
}
async function used(env, day, key) {
  const {results} = await env.DB.prepare("SELECT kind, n, neurons FROM ai_usage WHERE day = ? AND who = ?").bind(day, key).all();
  const o = {text: 0, image: 0, strike: 0, neurons: 0};
  for (const r of results) { o[r.kind] = r.n; o.neurons += r.neurons; }
  return o;
}
async function add(env, day, key, kind, neurons) {
  await env.DB.prepare(`INSERT INTO ai_usage (day, who, kind, n, neurons) VALUES (?, ?, ?, 1, ?)
    ON CONFLICT (day, who, kind) DO UPDATE SET n = n + 1, neurons = neurons + excluded.neurons`).bind(day, key, kind, neurons).run();
}
async function record(env, w, kind, neurons) {
  await Promise.all([add(env, w.day, w.id, kind, neurons), add(env, w.day, w.ip, kind, 0), add(env, w.day, "*", kind, neurons)]);
}

async function left(env, w) {
  const L = lim(env);
  const [me, net, all] = await Promise.all([used(env, w.day, w.id), used(env, w.day, w.ip), used(env, w.day, "*")]);
  const budget = Math.max(0, L.neurons - all.neurons);
  return {
    text: Math.max(0, Math.min(L.text - me.text, L.text * L.perIp - net.text)),
    image: Math.max(0, Math.min(L.image - me.image, L.image * L.perIp - net.image)),
    locked: me.strike >= L.strikes,
    budget,
  };
}

async function guarded(req, env, deps, kind, fn) {
  const w = await who(req, env, deps);
  const b = await deps.readBody(req);
  // Signed in: the account's 18+ flag decides. Guest: the page sends adult once an 18+ birth date is entered.
  const adult = w.adult ?? (b.adult === true);
  const l = await left(env, w);
  if (l.locked) throw new deps.HttpError(429, "AI tools are paused for you until tomorrow after too many filtered requests.");
  if (l[kind] <= 0) throw new deps.HttpError(429, kind === "image" ? "You've used today's AI pictures. More tomorrow!" : "You've used today's AI writing help. More tomorrow!");
  if (l.budget < (kind === "image" ? 200 : 250)) throw new deps.HttpError(503, "The game's AI budget for today is used up. It resets at midnight UTC.");
  try {
    const out = await fn(env, b, adult, deps);
    await record(env, w, kind, out.neurons);
    delete out.neurons;
    out.left = {...l, [kind]: l[kind] - 1};
    delete out.left.budget; delete out.left.locked;
    return deps.json(out);
  } catch (e) {
    if (e instanceof Blocked) {
      await record(env, w, "strike", GUARD_NEURONS);
      throw new deps.HttpError(422, e.reason);
    }
    if (e instanceof deps.HttpError) throw e;
    console.error("AI error", e);
    throw new deps.HttpError(502, "The AI tripped over its own feet. Try again in a moment.");
  }
}

async function config(req, env, deps) {
  const url = new URL(req.url);
  const adult = url.searchParams.get("adult") === "1";
  let remaining = null;
  try { const w = await who(req, env, deps), l = await left(env, w); remaining = {text: l.text, image: l.image, locked: l.locked}; } catch {}
  return deps.json({
    presets: presetList(adult),
    tones: TONES,
    text: (env.AI_TEXT_PROVIDER || "workers-ai"),
    images: (env.AI_IMAGE_PROVIDER || "workers-ai"),
    remaining,
  });
}

/* ---------------- helpers ---------------- */
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max);
function need(deps, cond, msg) { if (!cond) throw new deps.HttpError(400, msg); }

const RULES = `Rules: keep the player's idea and jokes, make it sharper. No real company or brand names, no real people, no slurs, nothing hateful or dangerous. Write in the same language the player wrote in.`;

/* ---------------- pitch polish + slide plan ---------------- */
const PITCH_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["name", "tagline", "pitch", "slides"],
  properties: {
    name: {type: "string", description: "Product name, max 40 characters"},
    tagline: {type: "string", description: "One punchy line, max 70 characters"},
    pitch: {type: "string", description: "One-card pitch for the daily duel, max 280 characters"},
    slides: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["title", "body", "picture", "style"],
        properties: {
          title: {type: "string", description: "Max 6 words"},
          body: {type: "string", description: "Max 25 words"},
          picture: {type: "string", description: "What the slide's picture shows, max 25 words, describing the product and scene only"},
          style: {type: "string", enum: ["studio", "lifestyle", "outdoor", "luxury", "infomercial", "kickstarter", "blueprint", "box"]},
        },
      },
    },
  },
};

async function pitch(env, b, adult, deps) {
  const name = clean(b.name, 60), text = clean(b.pitch, 1500), price = clean(b.price, 20);
  const n = Math.min(8, Math.max(3, +b.slides || 5));
  const tone = TONES.includes(b.tone) ? b.tone : "shopping-channel";
  need(deps, name || text, "Give the product a name or a rough pitch first.");
  let neurons = await moderate(env, `${name}\n${text}`, adult);
  const system = `You are the pitch coach in Fair Price, a browser game where players invent absurd products (and sometimes real weird ones) and pitch them to friends as slide shows. ` +
    `Polish the player's pitch in a ${tone} tone and plan exactly ${n} slides: a hook, the problem, the product, how it works, proof or fake testimonials, and a closing price reveal. ` +
    (adult ? "This is the 18+ board: cheeky adult humour is welcome, but nothing explicit or degrading. " : "Keep it family-friendly. ") + RULES;
  const user = `Product name: ${name || "(make one up)"}\n${price ? `Price: ${price}\n` : ""}Rough pitch:\n${text || "(none, invent one from the name)"}`;
  const r = await runText(env, {system, user, schema: PITCH_SCHEMA, maxTokens: 1400});
  neurons += r.neurons;
  const d = r.data || {};
  const out = {
    name: clean(d.name, 60), tagline: clean(d.tagline, 120), pitch: clean(d.pitch, 400),
    slides: (Array.isArray(d.slides) ? d.slides : []).slice(0, n).map(s => ({
      title: clean(s.title, 80), body: clean(s.body, 300), picture: clean(s.picture, 300),
      style: presetFor(s.style, adult) ? s.style : "studio",
    })),
  };
  // The model's own words go through the filter too.
  neurons += await moderate(env, [out.name, out.tagline, out.pitch, ...out.slides.map(s => `${s.title} ${s.body}`)].join("\n"), adult);
  return {...out, provider: r.provider, neurons};
}

/* ---------------- parody app listing ---------------- */
const APP_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["name", "developer", "subtitle", "category", "age", "rating", "ratings", "price", "colors", "icon", "screens", "reviews", "whatsNew"],
  properties: {
    name: {type: "string", description: "App name, max 24 characters"},
    developer: {type: "string", description: "Silly made-up developer name"},
    subtitle: {type: "string", description: "Max 30 characters"},
    category: {type: "string"},
    age: {type: "string", enum: ["4+", "9+", "12+", "17+"]},
    rating: {type: "number", description: "Average stars, 1.0 to 5.0"},
    ratings: {type: "string", description: "Number of ratings, like 12.4K"},
    price: {type: "string", description: "Free, or a price like 4.99"},
    colors: {type: "array", items: {type: "string", description: "Hex colour like #FF2D3D"}, description: "Two brand colours"},
    icon: {type: "string", description: "What the icon shows: one simple symbol, max 12 words"},
    screens: {
      type: "array", description: "Exactly 3 screenshots",
      items: {
        type: "object", additionalProperties: false, required: ["headline", "picture"],
        properties: {
          headline: {type: "string", description: "Screenshot caption, max 7 words"},
          picture: {type: "string", description: "What the app screen shows, max 25 words"},
        },
      },
    },
    reviews: {
      type: "array", description: "Exactly 2 short fake user reviews",
      items: {
        type: "object", additionalProperties: false, required: ["user", "stars", "title", "text"],
        properties: {user: {type: "string"}, stars: {type: "integer"}, title: {type: "string"}, text: {type: "string", description: "Max 30 words"}},
      },
    },
    whatsNew: {type: "string", description: "Funny update note, max 20 words"},
  },
};

async function app(env, b, adult, deps) {
  const idea = clean(b.idea, 600);
  need(deps, idea, "Describe the app idea first.");
  let neurons = await moderate(env, idea, adult);
  const system = `You write fake app-store listings for joke apps in Fair Price, a party game. The listing must look believable, deadpan and funny. ` +
    `The store is a parody called "App Shelf", so never mention Apple, the App Store, Google Play or any real company. ` +
    (adult ? "18+ board: adult innuendo is fine, nothing explicit, everyone is an adult. Age rating 17+. " : "Keep it family-friendly. ") + RULES;
  const r = await runText(env, {system, user: `App idea: ${idea}`, schema: APP_SCHEMA, maxTokens: 1000});
  neurons += r.neurons;
  const d = r.data || {};
  const hex = c => /^#[0-9a-f]{6}$/i.test(c) ? c : null;
  const colors = (Array.isArray(d.colors) ? d.colors.map(hex).filter(Boolean) : []).concat(adult ? ["#FF2D3D", "#0B0B0D"] : ["#2343D9", "#FFD21F"]).slice(0, 2);
  const out = {
    name: clean(d.name, 30), developer: clean(d.developer, 40), subtitle: clean(d.subtitle, 40), category: clean(d.category, 24),
    age: adult ? "17+" : (["4+", "9+", "12+", "17+"].includes(d.age) ? d.age : "12+"),
    rating: Math.min(5, Math.max(1, Math.round((+d.rating || 4.6) * 10) / 10)), ratings: clean(d.ratings, 10) || "1.2K",
    price: clean(d.price, 10) || "Free", colors, icon: clean(d.icon, 120),
    screens: (Array.isArray(d.screens) ? d.screens : []).slice(0, 3).map(s => ({headline: clean(s.headline, 60), picture: clean(s.picture, 300)})),
    reviews: (Array.isArray(d.reviews) ? d.reviews : []).slice(0, 2).map(v => ({user: clean(v.user, 24), stars: Math.min(5, Math.max(1, Math.round(+v.stars || 5))), title: clean(v.title, 50), text: clean(v.text, 240)})),
    whatsNew: clean(d.whatsNew, 160),
  };
  neurons += await moderate(env, [out.name, out.subtitle, out.whatsNew, ...out.screens.map(s => s.headline), ...out.reviews.map(v => `${v.title} ${v.text}`)].join("\n"), adult);
  return {...out, provider: r.provider, neurons};
}

/* ---------------- pictures ---------------- */
function readRef(deps, s) {
  if (!s) return null;
  const m = String(s).match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  need(deps, m, "The product photo must be a PNG, JPEG or WebP.");
  need(deps, m[2].length < 400_000, "The product photo is too big. The page shrinks it to 512 pixels first.");
  const bin = atob(m[2]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return {bytes, mime: m[1]};
}

async function image(env, b, adult, deps) {
  const preset = presetFor(b.preset, adult);
  need(deps, preset, "Pick a picture style.");
  const subject = clean(b.subject, 300), extra = clean(b.extra, 200);
  const ref = readRef(deps, b.ref);
  need(deps, subject || ref, "Say what the product is, or add a photo of it.");
  let neurons = await moderate(env, `${subject}\n${extra}`, adult);
  const what = ref ? `the product shown in image 0${subject ? ` (${subject})` : ""}` : subject;
  const prompt = [preset.prompt(what), extra, ref ? "Keep the product's real shape, colours and details from image 0." : "", SAFE_SUFFIX, adult ? ADULT_SUFFIX : ""].filter(Boolean).join(" ");
  const [w, h] = preset.size;
  const r = await runImage(env, {prompt, width: w, height: h, ref});
  neurons += r.neurons || 0;
  return {image: `data:${r.mime};base64,${r.b64}`, width: w, height: h, preset: b.preset, provider: r.provider, neurons};
}

