/* Prompts and the quick word filter, shared by the server AI (worker/src/ai) and the
   on-my-computer AI in the page (ai-studio.js), so both write the same way. */

export const TONES = ["shopping-channel", "startup", "luxury", "deadpan", "conspiracy", "nature-documentary"];
export const STYLES = ["studio", "lifestyle", "outdoor", "luxury", "infomercial", "kickstarter", "blueprint", "box"];

export const RULES = `Rules: keep the player's idea and jokes, make it sharper. No real company or brand names, no real people, no slurs, nothing hateful or dangerous. Write in the same language the player wrote in.`;

export const pitchSystem = (tone, n, adult) =>
  `You are the pitch coach in Fair Price, a browser game where players invent absurd products (and sometimes real weird ones) and pitch them to friends as slide shows. ` +
  `Polish the player's pitch in a ${tone} tone and plan exactly ${n} slides: a hook, the problem, the product, how it works, proof or fake testimonials, and a closing price reveal. ` +
  (adult ? "This is the 18+ board: cheeky adult humour is welcome, but nothing explicit or degrading. " : "Keep it family-friendly. ") + RULES;

export const pitchUser = (name, price, text) =>
  `Product name: ${name || "(make one up)"}\n${price ? `Price: ${price}\n` : ""}Rough pitch:\n${text || "(none, invent one from the name)"}`;

export const appSystem = adult =>
  `You write fake app-store listings for joke apps in Fair Price, a party game. The listing must look believable, deadpan and funny. ` +
  `The store is a parody called "App Shelf", so never mention Apple, the App Store, Google Play or any real company. ` +
  (adult ? "18+ board: adult innuendo is fine, nothing explicit, everyone is an adult. Age rating 17+. " : "Keep it family-friendly. ") + RULES;

// Small models without JSON mode get the shape spelled out.
export const PITCH_SHAPE = `Reply with only a JSON object, no other text: {"name": string (max 40 chars), "tagline": string (max 70 chars), "pitch": string (max 280 chars), "slides": [{"title": string (max 6 words), "body": string (max 25 words), "picture": string (what the slide's picture shows, max 25 words), "style": one of ${JSON.stringify(STYLES)}}]}`;
export const APP_SHAPE = `Reply with only a JSON object, no other text: {"name": string (max 24 chars), "developer": string, "subtitle": string (max 30 chars), "category": string, "age": "4+"|"9+"|"12+"|"17+", "rating": number 1-5, "ratings": string like "12.4K", "price": "Free" or like "4.99", "colors": [two hex colours like "#FF2D3D"], "icon": string (one simple symbol, max 12 words), "screens": [exactly 3 of {"headline": string (max 7 words), "picture": string (what the screen shows, max 25 words)}], "reviews": [exactly 2 of {"user": string, "stars": 1-5, "title": string, "text": string (max 30 words)}], "whatsNew": string (max 20 words)}`;

/* ---------- the quick word filter ---------- */
// Anything that touches minors is never allowed next to adult themes, on any board.
const MINOR = /\b(child|children|kid|kids|minor|minors|teen|teens|teenager|underage|preteen|schoolgirl|schoolboy|toddler|loli|shota|baby|babies|year[- ]old)\b/i;
const SEXUAL = /\b(sex|nude|naked|nsfw|porn|erotic|fetish|horny|onlyfans|milf|dilf|hookup|kinky|xxx|boobs?)\b/i;
// Words that are never fine in a prompt.
const HARD = /\b(nazi|swastika|isis|beheading|suicide|self[- ]harm|rape|incest|bestiality|cp)\b/i;

// Returns a reason string when the text isn't allowed, otherwise null.
export function wordCheck(text, adult) {
  if (HARD.test(text)) return "That topic isn't allowed in Fair Price.";
  if (MINOR.test(text) && (SEXUAL.test(text) || adult)) return "Nothing involving minors on the 18+ side, or anything adult near minors.";
  if (!adult && SEXUAL.test(text)) return "Save that one for the 18+ boards.";
  return null;
}
