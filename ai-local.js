/* Fair Price "on my computer" AI: free models that run inside the player's own browser on WebGPU.
   Nothing goes to our server and there are no daily limits; the player's graphics chip does the work.

   Text:     Gemma 4 E2B (Google, Apache-2.0) through Transformers.js, about 3.3 GB, downloaded once.
   Pictures: SD-Turbo (Stability AI) through web-txt2img + ONNX Runtime Web, about 2.4 GB, 512x512.
   The browser keeps both in its cache, so the download happens only the first time.

   Needs a browser with WebGPU (Chrome or Edge 113+, Safari 26+) and a reasonably recent computer:
   roughly 8 GB of memory and a GPU from the last few years (Apple M1 or newer is fine).
   Phones and older laptops keep using the server AI. */

const TJS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.webgpu.bundle.min.mjs";
const TXT2IMG = new URL("./vendor/web-txt2img/dist/index.js", import.meta.url).href;   // MIT, vendored (86 KB)
const GEMMA = "onnx-community/gemma-4-E2B-it-ONNX";

export const LOCAL_SIZES = {text: 3.3, image: 2.4};   // GB, for the "this downloads X" note

/* Can this browser run local models at all? */
export async function detectLocal() {
  if (!("gpu" in navigator)) return {ok: false, why: "This browser has no WebGPU. Try Chrome or Edge on a computer."};
  try {
    const a = await navigator.gpu.requestAdapter({powerPreference: "high-performance"});
    if (!a) return {ok: false, why: "WebGPU is turned off or your graphics chip isn't supported."};
    const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
    const mem = navigator.deviceMemory || 8;              // Chrome only, rounded down and capped at 8
    const bigBuffers = a.limits.maxBufferSize >= 1 << 30;
    if (mobile) return {ok: false, why: "These models are too big for a phone. The server AI works here."};
    if (mem < 8 || !bigBuffers) return {ok: true, weak: true, why: "Your computer may be too small for this. It might be slow or fail."};
    return {ok: true};
  } catch (e) { return {ok: false, why: "WebGPU couldn't start: " + e.message}; }
}

/* ---------------- text: Gemma 4 E2B ---------------- */
let gemma = null;
async function loadGemma(onProgress) {
  if (gemma) return gemma;
  gemma = (async () => {
    const T = await import(TJS);
    const files = {};
    const progress = p => {                                   // Transformers.js reports per file
      if (p.status === "progress" && p.total) { files[p.file] = [p.loaded, p.total]; }
      const v = Object.values(files), got = v.reduce((a, x) => a + x[0], 0), all = v.reduce((a, x) => a + x[1], 0);
      if (all) onProgress?.(got / all, `Downloading Gemma (${(got / 1e9).toFixed(1)} of ${(all / 1e9).toFixed(1)} GB)`);
    };
    const processor = await T.AutoProcessor.from_pretrained(GEMMA);
    const model = await T.Gemma4ForConditionalGeneration.from_pretrained(GEMMA, {dtype: "q4f16", device: "webgpu", progress_callback: progress});
    return {T, processor, model};
  })();
  try { return await gemma; } catch (e) { gemma = null; throw e; }
}

export async function localText({system, user, maxTokens = 900, onProgress, onToken}) {
  const {T, processor, model} = await loadGemma(onProgress);
  onProgress?.(1, "Writing…");
  // Gemma has no separate system role in its chat template, so the instructions lead the user turn.
  const messages = [{role: "user", content: [{type: "text", text: `${system}\n\n${user}`}]}];
  const prompt = processor.apply_chat_template(messages, {enable_thinking: false, add_generation_prompt: true});
  const inputs = await processor(prompt, null, null, {add_special_tokens: false});
  let out = "";
  await model.generate({
    ...inputs, max_new_tokens: maxTokens, do_sample: true, temperature: 0.9, top_p: 0.95,
    streamer: new T.TextStreamer(processor.tokenizer, {skip_prompt: true, skip_special_tokens: true,
      callback_function: t => { out += t; onToken?.(out); }}),
  });
  return parseJson(out);
}

function parseJson(s) {
  const t = String(s).replace(/```(?:json)?/g, "");
  try { return JSON.parse(t); } catch {}
  const m = t.match(/\{[\s\S]*\}/);
  if (m) try { return JSON.parse(m[0]); } catch {}
  throw new Error("Gemma's answer came out garbled. Try again.");
}

/* ---------------- pictures: SD-Turbo ---------------- */
let sd = null;
async function loadSd(onProgress) {
  if (sd) return sd;
  sd = (async () => {
    const [lib, ort, T] = await Promise.all([import(TXT2IMG), import(ORT), import(TJS)]);
    ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
    let tok = null;
    const r = await lib.loadModel("sd-turbo", {
      backendPreference: ["webgpu"], ort,
      tokenizerProvider: async () => {                      // SD-Turbo uses the CLIP tokenizer
        tok ||= await T.AutoTokenizer.from_pretrained("Xenova/clip-vit-base-patch16");
        tok.pad_token_id = 0;
        return (text, opts) => tok(text, opts);
      },
      onProgress: p => p.bytesDownloaded
        ? onProgress?.(Math.min(1, p.bytesDownloaded / (LOCAL_SIZES.image * 1e9)), `Downloading the picture model (${(p.bytesDownloaded / 1e9).toFixed(1)} of ${LOCAL_SIZES.image} GB)`)
        : onProgress?.(0.99, "Loading the picture model…"),
    });
    if (!r.ok) throw new Error(r.message || "The picture model didn't load: " + r.reason);
    return lib;
  })();
  try { return await sd; } catch (e) { sd = null; throw e; }
}

// Returns a data: URL (PNG, 512x512).
export async function localImage({prompt, onProgress}) {
  const lib = await loadSd(onProgress);
  onProgress?.(1, "Painting…");
  const g = await lib.generateImage({model: "sd-turbo", prompt: prompt.slice(0, 600), seed: Math.floor(Math.random() * 2 ** 31)});
  if (!g.ok) throw new Error(g.message || "The picture didn't come out: " + g.reason);
  return await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(g.blob); });
}
