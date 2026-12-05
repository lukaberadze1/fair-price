/* Where the AI work actually runs.

   Default: Cloudflare Workers AI through the AI binding in wrangler.toml. No API key, same
   Cloudflare account as the rest of the game, 10,000 free "neurons" a day.
     text   @cf/meta/llama-3.3-70b-instruct-fp8-fast (JSON mode)
     images @cf/black-forest-labs/flux-2-klein-4b (can also restyle an uploaded photo)

   Optional upgrades, switched on with a secret and a var (see README "AI tools"):
     AI_TEXT_PROVIDER = "claude"  + secret ANTHROPIC_API_KEY  (model from CLAUDE_MODEL)
     AI_TEXT_PROVIDER = "gemini"  + secret GEMINI_API_KEY     (gemini-2.5-flash-lite, has a free tier)
     AI_IMAGE_PROVIDER = "gemini" + secret GEMINI_API_KEY     (gemini-2.5-flash-image, paid per picture)
   If an upgrade fails, the call falls back to Workers AI. */
import Anthropic from "@anthropic-ai/sdk";

const CF_TEXT = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const CF_IMAGE = "@cf/black-forest-labs/flux-2-klein-4b";
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";

/* ---------- cost in Workers AI neurons ($0.011 per 1,000; 10,000 free a day) ---------- */
const usd2n = usd => Math.ceil(usd / 0.011 * 1000);
export const textNeurons = (inTok, outTok) => usd2n(inTok * 0.293e-6 + outTok * 2.253e-6);
export const imageNeurons = (w, h, withRef) => {
  const tiles = Math.ceil(w / 512) * Math.ceil(h / 512);
  return usd2n(tiles * 0.000287 + (withRef ? 0.000059 : 0));
};

/* ---------- text: returns {data, neurons, provider} ---------- */
export async function runText(env, {system, user, schema, maxTokens = 1200}) {
  const want = (env.AI_TEXT_PROVIDER || "workers-ai").toLowerCase();
  try {
    if (want === "claude" && env.ANTHROPIC_API_KEY) return await claudeText(env, system, user, schema, maxTokens);
    if (want === "gemini" && env.GEMINI_API_KEY) return await geminiText(env, system, user, schema, maxTokens);
  } catch (e) {
    console.error(`${want} text failed, using Workers AI`, e);
  }
  return cfText(env, system, user, schema, maxTokens);
}

async function cfText(env, system, user, schema, maxTokens) {
  if (!env.AI) throw new Error("No AI binding");
  const out = await env.AI.run(CF_TEXT, {
    messages: [{role: "system", content: system}, {role: "user", content: user}],
    response_format: {type: "json_schema", json_schema: schema},
    max_tokens: maxTokens, temperature: 0.9,
  });
  const data = typeof out.response === "string" ? parseJson(out.response) : out.response;
  const u = out.usage || {};
  return {data, neurons: textNeurons(u.prompt_tokens || 900, u.completion_tokens || maxTokens), provider: "workers-ai"};
}

async function claudeText(env, system, user, schema, maxTokens) {
  const client = new Anthropic({apiKey: env.ANTHROPIC_API_KEY});
  const model = env.CLAUDE_MODEL || "claude-opus-5-5";
  const msg = await client.beta.messages.create({
    model,
    max_tokens: Math.max(maxTokens * 3, 4000),             // room for thinking as well as the answer
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",                                  // a declined request is retried on a fallback model
    output_config: {effort: "low", format: {type: "json_schema", schema}},
    system,
    messages: [{role: "user", content: user}],
  });
  if (msg.stop_reason === "refusal") throw new Error("Claude declined");
  const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
  return {data: parseJson(text), neurons: 0, provider: "claude"};
}

async function geminiText(env, system, user, schema, maxTokens) {
  const r = await fetch(`${GEMINI}/gemini-2.5-flash-lite:generateContent`, {
    method: "POST",
    headers: {"content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY},
    body: JSON.stringify({
      systemInstruction: {parts: [{text: system + "\nReply with JSON only, matching this JSON Schema:\n" + JSON.stringify(schema)}]},
      contents: [{role: "user", parts: [{text: user}]}],
      generationConfig: {responseMimeType: "application/json", maxOutputTokens: maxTokens, temperature: 0.9},
    }),
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
  return {data: parseJson(text), neurons: 0, provider: "gemini"};
}

function parseJson(s) {
  try { return JSON.parse(s); } catch {}
  const m = String(s).match(/\{[\s\S]*\}/);           // models sometimes wrap JSON in prose or ```fences
  if (m) try { return JSON.parse(m[0]); } catch {}
  throw new Error("AI reply wasn't JSON");
}

/* ---------- images: returns {b64, mime, neurons, provider} ---------- */
// ref: optional {bytes: Uint8Array, mime} picture of the player's own product, under 512x512.
export async function runImage(env, {prompt, width, height, ref}) {
  const want = (env.AI_IMAGE_PROVIDER || "workers-ai").toLowerCase();
  if (want === "gemini" && env.GEMINI_API_KEY) {
    try { return await geminiImage(env, prompt, width, height, ref); }
    catch (e) { console.error("Gemini image failed, using Workers AI", e); }
  }
  return cfImage(env, prompt, width, height, ref);
}

async function cfImage(env, prompt, width, height, ref) {
  if (!env.AI) throw new Error("No AI binding");
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", String(width));
  form.append("height", String(height));
  if (ref) form.append("input_image_0", new Blob([ref.bytes], {type: ref.mime}), "product");
  const fr = new Response(form);                         // gives the multipart body and its boundary header
  const out = await env.AI.run(CF_IMAGE, {multipart: {body: fr.body, contentType: fr.headers.get("content-type")}});
  if (!out?.image) throw new Error("No image came back");
  return {b64: out.image, mime: sniff(out.image), neurons: imageNeurons(width, height, !!ref), provider: "workers-ai"};
}

async function geminiImage(env, prompt, width, height, ref) {
  const parts = [{text: `${prompt}\nAspect ratio about ${width}:${height}.`}];
  if (ref) parts.unshift({inlineData: {mimeType: ref.mime, data: toB64(ref.bytes)}});
  const r = await fetch(`${GEMINI}/gemini-2.5-flash-image:generateContent`, {
    method: "POST",
    headers: {"content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY},
    body: JSON.stringify({contents: [{role: "user", parts}], generationConfig: {responseModalities: ["IMAGE"]}}),
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const img = (j.candidates?.[0]?.content?.parts || []).find(p => p.inlineData)?.inlineData;
  if (!img) throw new Error("Gemini sent no image");
  return {b64: img.data, mime: img.mimeType || "image/png", neurons: 0, provider: "gemini"};
}

const sniff = b64 => b64.startsWith("/9j/") ? "image/jpeg" : b64.startsWith("iVBOR") ? "image/png" : b64.startsWith("UklG") ? "image/webp" : "image/jpeg";
function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
