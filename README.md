# Fair Price

**Play it:** https://lukaberadze1.github.io/fair-price/

A daily browser game about strange products. Some of them you can really buy. Some were made up. You decide which, then name the price.

The page is a single HTML file with no build step, hosted on GitHub Pages. The products, answers and each player's daily attempt live on a small server (a Cloudflare Worker with a D1 database, in `worker/`), so the answers can't be read from the page source. No accounts.

---

## How to play

Every day there are **3 products**. For each one:

1. **Real or fake?** Call it. A right call is worth **+50**.
2. **Name a price** within **20 seconds**. This is worth up to **+100**.
   - If the product is **real**, you're scored against its **real store price**.
   - If it's **fake**, you're scored against the **crowd price**: what everyone else guessed.
   - Your score depends on whether the product is *actually* real, not on what you called it. So the call and the price are linked: if you think it's fake, you're guessing what other people will say.
3. **The reveal:** a REAL or FAKE stamp, the target price, a dot for every other player's guess, and for real products a link to the store that sells it.

At the end you get a score out of 450, the percentage of players you beat, and a result to share:

```
Fair Price #5
✅🟩 ❌🟨 ✅🟥
290/450 · beat 42% of players
```

✅/❌ = right or wrong call · 🟩 price points ≥ 80 · 🟨 ≥ 40 · 🟥 below 40.

You get one go at today's game, stored on the server. If you refresh or close the page, the game continues where you left off, and the price timer keeps running on the server's clock while the page is closed. **Past days** can be replayed as practice once they're over; future days stay on the server. A product is never used on two days, so practising past days can't reveal a future answer. When every product has been used, the game shows a "restocking" screen until more are added; new products go at the end of `PRODUCTS` in `worker/src/products.js` and are played in that order.

---

## Scoring

### The call
`+50` if your real/fake call matches the truth, otherwise `0`.

### The price
Points depend on **how many times off** you were, not how many dollars, so a $9 product and a $400 product are scored the same way:

```
points = 100 × max(0, 1 − |ln(guess / target)| / ln(3))
```

| You were… | Points |
|---|---|
| exact | 100 |
| 10% off | ~91 |
| 25% off | ~80 |
| 2× off (too high or too low) | ~37 |
| 3× off or more | 0 |

Guessing too high and guessing too low are punished equally. If time runs out with no price, you get 0 price points.

### The crowd price (fake products)
To keep trolls and round numbers from deciding the target, the crowd price is the **average of three numbers**:

1. **Median:** the middle guess.
2. **Trimmed mean:** the average after dropping the lowest 10% and highest 10% of guesses.
3. **Mode:** the most common guess after rounding to 2 significant figures ($12.49 and $12.00 both count as $12), with ties going to the value closest to the median.

### "You beat X% of players"
Every player in the crowd is scored on the same products with the same rules, and your total is compared with theirs.

---

## The crowd

Until real players are pooled through a server, the crowd is **30 scripted players per product**. No AI is involved, just random numbers around a hidden "base price" (what people would *think* the product costs):

| Players | Type | How they guess |
|---|---|---|
| 15 | Normal | Base price with random spread, often ending in .99 or a whole dollar |
| 8 | Round-number lovers | Snap to $9.99, $10, $19.99, $25, $49.99 and so on |
| 4 | Lowballers | 30 to 60% of the base price |
| 2 | Big spenders | 1.8 to 3× the base price |
| 1 | Troll | Sometimes $0.01 or 40× the price |

Each player also calls real or fake, with a chance set per product (`fool`: how convincing it is).

The random numbers are **seeded by the product id**, so everyone gets the same crowd on the same day. Players are always anonymous, and there's no leaderboard.

## Daily products

- Day #1 is **1 December 2026**. A new day starts at **midnight UTC**, so everyone in the world plays the same products.
- The product list is shuffled once with a fixed seed. Day *n* takes the next 3 products in that order.
- Today's attempt is stored on the server, one row per product. The browser keeps only a random player id (`fair-price-player`) and a copy of finished scores for the Past days list.

---

## Products

Researched on **5 December 2026**. Every **real** product was found for sale at the price shown, and the game links to that store. Every **fake** was searched for and nothing like it turned up. That doesn't prove it doesn't exist anywhere, so check new fakes the same way.

### Real (13)

| Product | Price | Source |
|---|---|---|
| Banana Slicer (Hutzler 571) | $8.95 | Target |
| Yodelling Pickle | $14.95 | The Vermont Country Store |
| Potty Putter | $12.99 | Amazon |
| Baby Mop Onesie | $9.99 | Walmart |
| Ostrich Pillow | $99.00 | ostrichpillow.com |
| Desk Foot Hammock | $13.00 | Walmart |
| Dog Umbrella (Pet Life) | $16.99 | PetSmart |
| Pizza Scissors (Dreamfarm Scizza) | $34.95 | Target |
| Pet Rock (Super Impulse) | $9.99 | Paper Source |
| Beard Bib (Beard King) | $9.99 | eBay |
| Self-Stirring Mug | $12.99 | Walmart |
| Dog Bed for Humans (Plufl) | $399.00 | Amazon (others list $499) |
| Karaoke Shower Head (Jomoo) | $72.00 (CA$99.99) | A Novel Store |

### Fake (15)

GPS Socks · Cat Shoehorn · Roasting Smoke Detector · Sneaker Rear-View Mirrors · Monogrammed Grapes · Bread Clip Club · Silent Popcorn · Squat Lock Fridge · Goldfish Tuxedo · Email Rubber Duck · Spray-On Socks · One Sock a Month · Sofa Seatbelt · Spaghetti Sorter · Stranger's Grocery List

**Rejected while researching, because they turned out to exist:** deflating alarm pillow, candy phone case, personal space bubble, weighing doormat, elbow cup holder, "are you late" watch, music-playing tea mug, reading-reminder bookmark.

### Adding a product
Products are the `PRODUCTS` array in `worker/src/products.js` (the server's copy; players never download it). Redeploy the Worker after changing it:

```js
// real
{id:"banana", real:true, name:"Banana Slicer", desc:"…", price:8.95, store:"Target", link:"https://…", base:7, fool:.45},
// fake
{id:"gpssock", real:false, name:"GPS Socks", desc:"…", base:29, fool:.45},
```

- `id` must be unique and never change, because it seeds that product's crowd.
- `base` is what the crowd thinks it costs. `fool` is the share of the crowd that says "real".
- Add new products at the end of the list. Removing or reordering any of the first 28 changes which products landed on past days.

---

## Files

```
index.html               the page: interface, timer, practice scoring
worker/src/index.js      the API: today's products, one attempt per day, reveals
worker/src/game.js       day order, the crowd, scoring
worker/src/products.js   products and answers (server only)
worker/schema.sql        the D1 tables
worker/wrangler.toml     Worker settings
README.md                this file
```

The page is hosted with GitHub Pages straight from the `main` branch. The `API` constant near the top of the script in `index.html` points it at the Worker; `?api=<url>` in the address overrides it.

### The server

| Endpoint | What it does |
|---|---|
| `GET /api/today` | Today's products (name and description only) and, with the `X-Player` header, your progress so far |
| `POST /api/player` | A new player id. Capped at 5 per network per day, so clearing the browser doesn't give endless tries |
| `POST /api/call` `{day, idx, call}` | Real or fake, once per product, in order. Starts the 20-second price timer on the server's clock |
| `POST /api/answer` `{day, idx, guess}` | Your price, once. Late answers (over 20 s plus 3 s for lag) count as no price. Returns that product's reveal only |
| `GET /api/day/:n` | A finished day with every answer, for practice. Future days and today return 403 |

**Run it locally** (needs Node 18+):

```
cd worker
npm install
npm run dev                  # creates the local database and serves the API on http://localhost:8787
```

Then serve the page from the repo root (`python3 -m http.server 8000`) and open http://localhost:8000. On localhost the page talks to the local API by itself.

**Deploy** (needs a free Cloudflare account):

```
cd worker
npx wrangler login
npx wrangler d1 create fair-price               # copy the database_id it prints into wrangler.toml
npx wrangler d1 execute fair-price --remote --file=schema.sql
npx wrangler secret put IP_SALT                 # any long random string
npx wrangler deploy                             # prints the Worker's URL
```

Put the printed URL in the `API` constant in `index.html`. If the page is served from anywhere other than `https://lukaberadze1.github.io`, add that origin to `ALLOWED_ORIGINS` in `wrangler.toml`.

## Roadmap

- A small server to pool real players' guesses (the scripted crowd fades out as real players arrive)

The full plan is in [ROADMAP.md](ROADMAP.md).
- Private rooms where the crowd is your own group chat
- Product pictures: real photos versus AI-generated ones
- Making sure each day has at least one real and one fake product
