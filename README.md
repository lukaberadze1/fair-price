# Fair Price

**Play it:** https://fairprice.playstopover.me (once deployed; until then https://lukaberadze1.github.io/fair-price/)

A daily browser game about strange products. Some of them you can really buy. Some were made up. You call real or fake, bet on how sure you are, then name the price.

The page is plain HTML, CSS and JavaScript with no build step, hosted on GitHub Pages. The products, answers, the crowd and each player's daily attempt live on a small server (a Cloudflare Worker with a D1 database, in `worker/`), so the answers can't be read from the page. No sign-up needed.

---

## How to play

Every day there are **5 products**, the same for everyone in the world. A new day starts at **midnight UTC**. The last product is the **Big Ticket**: something expensive, and every point on it counts **double**.

For each product:

1. **Name a price** within **25 seconds** (the timer starts when the product appears). The slider is log-scale, $1 to $10,000 for every product, starting at $100, so it gives nothing away; type in the box to fine-tune. Up to **+100**.
   - **Real** products: scored against the real store price.
   - **Fake** products: scored against the **crowd price**, what everyone else guessed.
   - The price comes first, so your real/fake call can't pull your price up or down.
2. **Real or fake?** Swipe the tag (right = real, left = fake), tap a button, or press <kbd>→</kbd> / <kbd>←</kbd>.
3. **How sure?** This is a bet on your call:
   | | Right | Wrong |
   |---|---|---|
   | **Sure** | +75 | −25 |
   | **Maybe** | +40 | 0 |
4. **The reveal:** the REAL / FAKE stamp, every player's guess as a bar chart, the target price, your marker, your points, and how many players were fooled. Real products link to the store.

The most you can score in a day is **1,050**. At the end you get a **receipt**: each product, your total, the share of players you beat, a barcode of your day, a **share picture** (1080 × 1350) and a share text:

```
Fair Price #12 🏷️
✅🟩 ✅🟨 ❌🟥 ✅🟩 💥✅🟩
612/1050 · top 9% · 🔥4
fooled by: Karaoke Shower Head
fairprice.playstopover.me
```

✅/❌ = right or wrong call · 🟩 price points ≥ 80 · 🟨 ≥ 40 · 🟥 below 40 · 💥 = the Big Ticket.

You get one go at today's game, stored on the server. A refresh continues where you stopped, and the price timer keeps running on the server's clock while the page is closed. **Practice** replays any finished day with its final crowd. **Stats** shows your streak, best and average scores, how often your calls are right, whether you guess too high or too low, and a title from your play style (Lie Detector, Bargain Hunter, Big Spender, Loud and Wrong…). One missed day a week is covered by a **streak freeze** automatically.

Keyboard: <kbd>←</kbd>/<kbd>F</kbd> fake, <kbd>→</kbd>/<kbd>R</kbd> real, <kbd>S</kbd> sure, <kbd>M</kbd> maybe, <kbd>↑</kbd>/<kbd>↓</kbd> nudge the price (<kbd>Shift</kbd> for big steps), <kbd>Enter</kbd> lock in and next.

---

## Scoring

**Price points** depend on how many *times* off you were, not how many dollars, so a $9 product and a $400 product are scored the same way:

```
points = 100 × max(0, 1 − |ln(guess / target)| / ln(3))
```

Exact = 100 · 10% off ≈ 91 · 25% off ≈ 80 · 2× off ≈ 37 · 3× off or more = 0. No price before time runs out = 0.

**The crowd price** (the target for fake products) is the average of three numbers, so trolls and round numbers can't decide it: the **median**, the **trimmed mean** (lowest and highest 10% dropped) and the **mode** (guesses rounded to 2 significant figures). Your fake-product target is the crowd at the moment you answer, without your own guess; early players set the price for later ones. Your score is locked when you answer; the chart and "you beat X%" keep moving until midnight UTC.

## The crowd

The crowd is **real players**, plus **30 scripted players per product** while a product has few real guesses. Each bot counts for `max(0, 1 − realGuesses / 200)` of a player, so on a quiet day the game still works and on a busy day it's all real players. Bots guess around a hidden "base price" (normal guessers, round-number lovers, lowballers, big spenders and a troll), call real or fake with a per-product chance (`fool`), and pick Sure or Maybe. They're seeded by the product id, so everyone sees the same bots.

**Anti-cheat:** one attempt per player per day on the server, and new player ids are capped per network per day (the IP is kept only as a salted hash that changes daily). Answers faster than 400 ms and guesses more than 50× away from the price stay out of the crowd. Requests are rate-limited per IP.

"**You beat X%**" compares your total with everyone who finished today, plus the bots' totals (with the same fading weight).

## Daily products

- Day #1 is **1 December 2026**. Days change at midnight UTC.
- Products sit in three pools, each shuffled once with a fixed seed: everyday real, everyday fake, and **Big Ticket**. Each day takes 4 everyday products and 1 Big Ticket, with 2 or 3 real products in total (chosen per day), and walks through each pool in order.
- Adding products to a pool changes which products land on future days, so add them before they're needed and not mid-day.

## Products

Products are the `PRODUCTS` array in `worker/src/products.js`, the server's copy; players never download it.

```js
// real
{id:"banana", real:true, name:"Banana Slicer", desc:"…", price:8.95, store:"Target", link:"https://…", base:7, fool:.45, pic:["1f34c","1f52a"], checked:"2026-12-05"},
// fake Big Ticket
{id:"catlift", big:true, real:false, name:"Cat Elevator", desc:"…", base:450, fool:.35, pic:["1f408","1f6d7"], checked:"2026-12-05"},
```

- `id` must be unique and never change: it seeds the product's bots.
- `price` in US dollars (real products only). `checked`: the day the price was checked (real) or the day it was searched for and not found (fake).
- `base`: what the crowd thinks it costs. `fool`: the share of bots that say "real".
- `big`: in the Big Ticket pool.
- `pic`: two picture names, the main object and a small badge. They are Microsoft's [Fluent 3D emoji](https://github.com/microsoft/fluentui-emoji) (MIT), from the npm package `@lobehub/fluent-emoji-3d`, copied into `img/e/`. One style for every product, so a picture never gives the answer away. To add one: `npm pack @lobehub/fluent-emoji-3d`, then copy `package/assets/<name>.webp` into `img/e/`.
- Descriptions are written the same way for real and fake: one or two plain sentences, like a store listing, with no jokes.

As of 5 December 2026: 26 everyday real, 22 everyday fake, 8 real and 5 fake Big Tickets. Every real price was checked that day at the linked store; every fake was searched for, and ideas that turned out to exist were dropped (sock-folding gadget, smart compliment mirror, weighing sofa, golf-ball robot, fridge light dimmer, named ice cubes, dog massage recliner, trampoline bed and others).

---

## Files

```
index.html               the page shell
css/app.css              the look: every colour, font and radius is a token at the top
js/app.js                the game, practice, stats, the share picture, sound
js/board.js              Nonsense Tank: boards, posts, composer, wallet, sign-in, settings, 18+ mode
sw.js                    offline shell and pictures, cached past days
manifest.webmanifest     install as an app
img/                     icons, share preview, product pictures (img/e/)
worker/src/index.js      the API router
worker/src/daily.js      today's game, one attempt per day, reveals, results, stats
worker/src/game.js       rules: day order, bots, crowd price, scoring, streaks, titles
worker/src/products.js   products and answers (server only)
worker/src/products-batchN.js  catalog batches, appended in order (see "Daily products")
worker/src/util.js       helpers: JSON, hashing, caching, rate limit
worker/src/accounts.js   accounts: username + password (email optional), Google, sessions, date of birth for 18+
worker/src/board.js      Nonsense Tank boards: posts, slides, uploads, votes, reactions, comments, reports, admin
worker/src/market.js     the coin market: wallets, buy/sell, fade, index, bonds, price ticks, weekly leaders
worker/src/ai/           AI tools: routes and limits (index.js), providers, content filter, picture styles
ai-studio.js             the AI Studio panel the post composer mounts (pitch, product photos, joke-app mockups)
ai-local.js              the "my computer" engine: Gemma 4 and SD-Turbo in the browser on WebGPU
js/ai-prompts.js         prompts and the word filter, shared by the server and the page
vendor/web-txt2img/      in-browser SD-Turbo runner (MIT)
studio.html              a stand-alone page for trying the AI Studio
worker/schema.sql        the D1 tables
worker/wrangler.toml     Worker settings
```

### The server

| Endpoint | What it does |
|---|---|
| `GET /api/today` | Today's products (name, description, picture), the rules, and with the `X-Player` header your progress, result and streak |
| `POST /api/player` | A new player id (capped per network per day) |
| `POST /api/start` `{day, idx}` | Shows a product, in order: starts its 25-second timer on the server's clock |
| `POST /api/answer` `{day, idx, guess}` | Your price, once. Late answers (over 25 s plus 3 s for lag) count as no price. Reveals nothing |
| `POST /api/call` `{day, idx, call, sure}` | Real or fake and Sure or Maybe, once. Returns that product's reveal only, and the day's result after the last one |
| `GET /api/day/:n` | A finished day with every answer and the final crowd, for practice. Today and future days return 403 |
| `GET /api/me` | Your streak, stats, title and score history |

Nonsense Tank routes are listed at the top of `worker/src/index.js` (`/api/auth/*`, `/api/posts`, `/api/media`, `/api/market/*` and more). A cron trigger runs every 15 minutes to move market prices.

### Run it locally (Node 18+)

```
cd worker
npm install
npm run dev                  # creates the local database and serves the API on http://localhost:8787
```

The `[ai]` binding needs a Cloudflare login even locally. Without one, run a copy of `wrangler.toml` without the `[ai]` block (`npx wrangler dev -c .wrangler-test.toml`); the AI tools then answer with an error and everything else works.

Then serve the page from the repo root (`python3 -m http.server 8000`) and open http://localhost:8000. On localhost the page talks to the local API by itself. To allow more than 5 test players a day, put `NEW_PLAYERS_PER_IP_PER_DAY="1000"` in `worker/.dev.vars`.

### Deploy (free Cloudflare account)

```
cd worker
npx wrangler login
npx wrangler d1 create fair-price               # copy the database_id it prints into wrangler.toml
npx wrangler kv namespace create MEDIA          # copy the id it prints into wrangler.toml (uploaded pictures and videos)
npx wrangler d1 execute fair-price --remote --file=schema.sql   # safe to run again after updates: it only adds what's missing
npx wrangler secret put IP_SALT                 # any long random string
npx wrangler secret put GOOGLE_CLIENT_ID        # optional: turns on "Continue with Google"
# AI tools need nothing extra: the [ai] binding in wrangler.toml uses Workers AI on the same account.
npx wrangler deploy                             # prints the Worker's URL
```

To review reports at `#/admin`, make your account an admin once: `npx wrangler d1 execute fair-price --remote --command "UPDATE accounts SET role = 'admin' WHERE username = 'yourname'"`.

Put the printed URL in the `API` constant at the top of `js/app.js` (`?api=<url>` in the address overrides it). The page origins allowed to call the API are `ALLOWED_ORIGINS` in `wrangler.toml`.

**Custom domain** `fairprice.playstopover.me`: add a DNS record `CNAME fairprice → lukaberadze1.github.io`, then add a file named `CNAME` containing `fairprice.playstopover.me` to the repo root (or set it under Settings → Pages). Stopover on `playstopover.me` is not affected.

## AI tools

Players get an **AI Studio** while making a post (`ai-studio.js`; try it alone at `studio.html`):

- **Pitch & slides.** Type a rough idea; the AI keeps the jokes, writes a name, tagline and a one-card pitch (280 characters, for the daily duel), and plans 3 to 8 slides. Each slide gets a picture in a matching style with one click. Slides are drawn as 1080×1350 hang-tag cards on the pegboard.
- **Product photo.** Pick a style and say what the product is, or upload a photo of something you made and the AI restages it. Styles: white-background studio shot, in a home, outdoors, luxury ad, 90s TV shopping, crowdfunding hero, patent drawing, retail box; on 18+ boards also After Hours and joke-shop window.
- **Joke app.** Describe a silly app and get a believable listing on **App Shelf**, our own parody store (no Apple or Google names, logos or layouts), drawn as a listing slide plus three phone screenshots. The words are drawn by the page, so they're always spelled right; the icon and screen art can be AI pictures.

| Endpoint | What it does |
|---|---|
| `GET /api/ai/config` | Picture styles, tones, and how many AI uses this player has left today |
| `POST /api/ai/pitch` `{name, pitch, price?, slides?, tone?, adult?}` | Polished pitch plus slide plan |
| `POST /api/ai/app` `{idea, adult?}` | Parody app listing (text) |
| `POST /api/ai/image` `{preset, subject, extra?, ref?, adult?}` | One picture as a `data:` URL. `ref` is your own photo, shrunk to 512 px by the page |

**Where it runs.** By default everything runs on **Cloudflare Workers AI**, on the same Cloudflare account as the rest of the game, with no API key: Llama 3.3 70B writes the text, FLUX.2 [klein] 4B makes the pictures, and Llama Guard 3 filters everything. Workers AI gives 10,000 free "neurons" a day, which is roughly 60 to 80 AI actions a day across the whole game (a picture is about 105 neurons, a pitch polish about 200). On the $5/month Workers Paid plan, extra use costs $0.011 per 1,000 neurons, about $0.0012 a picture.

**On the player's own computer.** The Studio has a second switch, **My computer (free, unlimited)**, that runs open models inside the browser on WebGPU, so nothing goes to our server and there are no daily limits:

| Job | Model | Download (once, then cached) |
|---|---|---|
| Writing | Gemma 4 E2B (Google, Apache-2.0) via Transformers.js | about 3.3 GB |
| Pictures | SD-Turbo (Stability AI) via ONNX Runtime Web and `web-txt2img` (MIT, vendored in `vendor/`) | about 2.4 GB, 512×512 |

It needs Chrome or Edge 113+ (or another browser with WebGPU) on a computer from the last few years with about 8 GB of memory; Apple M1 or newer is fine. Phones and older laptops don't get the option and keep using the server AI. Restaging your own photo still needs the server. The word filter runs in the page too, but anything made locally should be checked again when it's posted. `js/ai-prompts.js` holds the prompts and word list that both engines share.

 each switched on with one secret and one setting in `wrangler.toml`. If an upgrade fails, the call falls back to Workers AI.

| Upgrade | Secret | Setting | Cost |
|---|---|---|---|
| Claude writes the pitches | `npx wrangler secret put ANTHROPIC_API_KEY` | `AI_TEXT_PROVIDER = "claude"` (model in `CLAUDE_MODEL`) | Paid per use. Claude Opus 5.5: $4 / $20 per million tokens in/out. Claude Haiku 5.5 (`claude-haiku-5-5`): $0.10 / $0.50 |
| Gemini writes the pitches | `npx wrangler secret put GEMINI_API_KEY` | `AI_TEXT_PROVIDER = "gemini"` | Free tier on Gemini 2.5 Flash-Lite (Google may use free-tier data to improve its products) |
| Gemini makes the pictures | same `GEMINI_API_KEY` | `AI_IMAGE_PROVIDER = "gemini"` | Gemini 2.5 Flash Image: about $0.039 a picture, no free tier. Better at restyling photos and at text inside pictures |

**Limits and safety.** Anyone can use the game, so every AI request:

1. needs a player id, and counts against daily limits per player (`AI_TEXT_PER_DAY` = 12, `AI_IMAGES_PER_DAY` = 8), per network (`AI_IP_MULTIPLIER` = 3 players' worth) and for the whole game (`AI_DAILY_NEURONS` = 9,000, which keeps Workers AI free);
2. goes through a word check and Llama Guard 3, both before the AI writes and again on what it wrote. Violence, crime, weapons, hate, self-harm, privacy, defamation and election content are always blocked. Sexual content is blocked except on 18+ boards, and nothing touching minors is ever allowed there. Every picture prompt also asks for no real brands, no real people and no nudity;
3. counts filter hits: after `AI_STRIKES_PER_DAY` (5), that player's AI tools are off until midnight UTC.

The picture styles live in `worker/src/ai/presets.js`; add one there and it shows up in the Studio.

## Roadmap

The full plan is in [ROADMAP.md](ROADMAP.md). Next: optional accounts (Google, or username and password), the **Nonsense Tank** boards (product slide shows, upvotes, comments, reactions and a coin stock market), and the 18+ mode.
