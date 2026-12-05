/* Ready-made picture styles. A player picks one and only types what the product is;
   the style text below is added on the server, so prompts stay consistent and safe. */

// Added to every picture prompt. Keeps the look on-brand and out of trouble.
export const SAFE_SUFFIX =
  "No real brand logos or trademarks, no real people or celebrities, no text watermarks. " +
  "Everyone fully clothed, no nudity, safe-for-work, playful.";

// 18+ mode: cheeky, not explicit.
export const ADULT_SUFFIX =
  "Adult humour is fine but keep it suggestive at most: no nudity, no sexual acts, everyone clearly an adult and fully clothed.";

export const IMAGE_PRESETS = {
  studio: {
    label: "Studio shot (white background)",
    hint: "Main shop photo",
    size: [1024, 1024],
    prompt: p => `Professional e-commerce product photograph of ${p}. Isolated on a pure seamless white background, soft-box studio lighting, gentle shadow under the product, crisp focus, centred, 3/4 angle, high-end catalogue look.`,
  },
  lifestyle: {
    label: "In a home",
    hint: "Product being used in a cosy flat",
    size: [1024, 1024],
    prompt: p => `Lifestyle advertising photo of ${p} in use in a bright, modern Scandinavian living room, natural window light, shallow depth of field, warm and inviting, magazine quality.`,
  },
  outdoor: {
    label: "Outdoors / adventure",
    hint: "Mountains, beach, city street",
    size: [1024, 1024],
    prompt: p => `Outdoor adventure campaign photo of ${p}, golden-hour light, dramatic landscape behind, energetic and aspirational, shot on a full-frame camera.`,
  },
  luxury: {
    label: "Luxury ad",
    hint: "Dark marble, gold light",
    size: [1024, 1024],
    prompt: p => `Luxury advertisement of ${p} on a black marble pedestal, dramatic rim lighting, gold accents, dark moody background, glossy reflections, perfume-ad elegance.`,
  },
  infomercial: {
    label: "90s TV shopping",
    hint: "Loud, cheesy, as seen on TV",
    size: [1024, 1024],
    prompt: p => `1990s late-night TV shopping still of ${p}: over-lit studio set, saturated colours, cheesy happy presenter's hands demonstrating it, VHS grain and slight colour bleed.`,
  },
  kickstarter: {
    label: "Crowdfunding hero",
    hint: "Clean startup campaign look",
    size: [1344, 768],
    prompt: p => `Crowdfunding campaign hero image for ${p}: clean pastel background, product floating at an angle, soft shadows, friendly tech-startup style, lots of empty space on the left.`,
  },
  blueprint: {
    label: "Patent drawing",
    hint: "Technical blueprint diagram",
    size: [1024, 1024],
    prompt: p => `Vintage patent-office technical drawing of ${p}: exploded view, fine black ink linework on aged cream paper, numbered callout lines without readable words, engineering blueprint style.`,
  },
  box: {
    label: "Retail box",
    hint: "Packaging on a shop shelf",
    size: [1024, 1024],
    prompt: p => `Product packaging box for ${p}, standing on a supermarket shelf, bold colourful cardboard design with a big product photo on the front, realistic retail photo.`,
  },
  // Used by the app mockup tool. The phone frame and words are drawn by the page, not the model,
  // because image models still misspell text.
  app_icon: {
    label: "App icon",
    hint: "Square app icon art",
    size: [512, 512],
    hidden: true,
    prompt: p => `Mobile app icon artwork for an app called ${p}: one bold simple symbol, flat vector style with subtle gradient, centred, vivid colours, no words or letters, square composition filling the frame.`,
  },
  app_screen: {
    label: "App screen art",
    hint: "Picture inside a phone screen",
    size: [768, 1344],
    hidden: true,
    prompt: p => `Polished mobile app UI illustration for ${p}: modern friendly interface graphics, cards and buttons and avatars, clean flat design, vibrant palette, portrait phone screen layout, no readable text.`,
  },
};

// 18+ boards get two extra backdrops (still not explicit).
export const ADULT_PRESETS = {
  afterhours: {
    label: "After Hours (18+)",
    hint: "Neon red lounge at night",
    size: [1024, 1024],
    adult: true,
    prompt: p => `Moody advertising photo of ${p} on a glossy black bar counter, neon red light, cocktail-lounge atmosphere at midnight, cinematic and cheeky.`,
  },
  novelty: {
    label: "Joke shop window (18+)",
    hint: "Gag-gift shop display",
    size: [1024, 1024],
    adult: true,
    prompt: p => `Product display of ${p} in the window of a tongue-in-cheek adult novelty gift shop, red velvet, spotlight, playful and tasteful, nothing explicit.`,
  },
};

export function presetFor(id, adult) {
  const p = IMAGE_PRESETS[id] || (adult && ADULT_PRESETS[id]);
  return p || null;
}

// What the page shows in its style picker.
// template lets the page build the same prompt for the on-my-computer picture model.
export function presetList(adult) {
  const all = {...IMAGE_PRESETS, ...(adult ? ADULT_PRESETS : {})};
  return Object.entries(all).map(([id, v]) => ({id, label: v.label, hint: v.hint, adult: !!v.adult, hidden: !!v.hidden, template: v.prompt("{subject}")}));
}
