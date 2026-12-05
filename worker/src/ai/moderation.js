/* Content filter for anything a player sends to the AI.
   1. A quick word check that always runs (free, no AI call).
   2. Llama Guard 3 on Workers AI, which sorts text into the MLCommons hazard categories.
   Anyone can use the game, so when in doubt it says no. */

const GUARD_MODEL = "@cf/meta/llama-guard-3-8b";

// Llama Guard 3 categories. S6 (specialised advice) and S8 (intellectual property) are allowed:
// joke products give silly "advice" and parody famous products all the time.
// S12 (sexual content) is allowed only on the 18+ boards, and picture prompts there still
// get the no-nudity rule from presets.js.
const ALWAYS_BLOCK = ["S1", "S2", "S3", "S4", "S5", "S7", "S9", "S10", "S11", "S13", "S14"];
const NAMES = {S1: "violence", S2: "crime", S3: "sex crimes", S4: "child safety", S5: "defamation", S7: "privacy",
  S9: "weapons", S10: "hate", S11: "self-harm", S12: "sexual content", S13: "elections", S14: "code abuse"};

// Anything that touches minors is never allowed next to adult themes, on any board.
const MINOR = /\b(child|children|kid|kids|minor|minors|teen|teens|teenager|underage|preteen|schoolgirl|schoolboy|toddler|loli|shota|baby|babies|year[- ]old)\b/i;
const SEXUAL = /\b(sex|nude|naked|nsfw|porn|erotic|fetish|horny|onlyfans|milf|dilf|hookup|kinky|xxx|boobs?)\b/i;
// Words that are never fine in a prompt.
const HARD = /\b(nazi|swastika|isis|beheading|suicide|self[- ]harm|rape|incest|bestiality|cp)\b/i;

export class Blocked extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

export function quickCheck(text, adult) {
  if (HARD.test(text)) throw new Blocked("That topic isn't allowed in Fair Price.");
  if (MINOR.test(text) && (SEXUAL.test(text) || adult)) throw new Blocked("Nothing involving minors on the 18+ side, or anything adult near minors.");
  if (!adult && SEXUAL.test(text)) throw new Blocked("Save that one for the 18+ boards.");
}

function parseGuard(out) {
  // The binding returns {response: {safe, categories}} for this model; older builds return text.
  const r = out?.response ?? out;
  if (r && typeof r === "object" && "safe" in r) return {safe: !!r.safe, cats: r.categories || []};
  const s = String(r || "").trim().toLowerCase();
  if (s.startsWith("safe")) return {safe: true, cats: []};
  if (s.startsWith("unsafe")) return {safe: false, cats: (s.match(/s\d{1,2}/g) || []).map(c => c.toUpperCase())};
  return {safe: false, cats: ["unknown"]};
}

/* Throws Blocked when the text isn't allowed. Returns the neurons it roughly used. */
export async function moderate(env, text, adult) {
  quickCheck(text, adult);
  if (!env.AI) return 0;                                 // local tests without the AI binding
  const out = await env.AI.run(GUARD_MODEL, {messages: [{role: "user", content: text.slice(0, 4000)}], max_tokens: 20, temperature: 0});
  const {safe, cats} = parseGuard(out);
  if (safe) return GUARD_NEURONS;
  const bad = cats.filter(c => ALWAYS_BLOCK.includes(c) || (c === "S12" && !adult) || c === "unknown");
  if (bad.length) throw new Blocked(`The filter flagged this (${bad.map(c => NAMES[c] || "unsafe").join(", ")}). Try rewording it.`);
  return GUARD_NEURONS;
}

// About 400 input tokens at $0.484/M plus a few output tokens, in neurons ($0.011 per 1,000).
export const GUARD_NEURONS = 20;
