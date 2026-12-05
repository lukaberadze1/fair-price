# Fair Price: roadmap to launch and growth

Written 5 December 2026. The order matters: each stage builds on the one before.

- **Stage 1:** make the daily game impossible to break.
- **Stage 2:** make it feel modern.
- **Stage 3:** give players reasons to come back.
- **Stage 4:** launch.
- **Stage 5:** Pitch Party, the live party mode.
- **Stage 6:** the Pitch Board, where players' pitches feed back into the daily game.

---

## Stage 0: problems in the current prototype

These come from reading `index.html`. Fix them before anything else.

| # | Problem | Why it matters |
|---|---|---|
| 1 | **"Play all 28 products"** and **Past days** show every product, including the ones for future days. | One curious player can post every answer. The daily game is spoiled for everyone. |
| 2 | **All answers are in the page source**: `real`, `price`, `link`. | Anyone who opens the developer tools sees the answers. |
| 3 | **A refresh in the middle of a game restarts it.** The result is saved only at the end. | Players can see the answers, refresh, and get a perfect score. |
| 4 | **The crowd is 30 bots.** "Beat 42%" and the crowd price for fake products are made up. | The game's main idea, guessing what other people think, isn't real yet. |
| 5 | **Fake products read like jokes** ("Boots not included", "for formal occasions"), while real products read like store listings. | Players learn to spot fakes by the writing style, not by thinking. |
| 6 | **Only 28 products** (9 days). | The game runs out of content in about a week. |
| 7 | **Prices are in US dollars only, and the links go to US stores.** | Players outside the US (you included) get prices that feel off. |
| 8 | **No pictures.** | Today a product game without photos looks like a prototype. |
| 9 | **A 20-second timer, with typing on a phone keyboard.** | Opening the keyboard uses up much of the time. |

---

## Stage 1: a game that can't be broken

### 1.1 Backend
Use a small server: a Cloudflare Worker with a D1 database (SQL) and KV for caching. It's cheap, fast everywhere, and needs no machine to look after.

```
GET  /api/today              → today's products (name, description, picture), no answers
POST /api/answer             → {product, call, guess, ms}: the server stores it and returns the reveal for that product only
GET  /api/result/:day        → your score, your percentile, the crowd for each product
GET  /api/day/:n             → a past day (only after that day is over)
```

- **The server holds the answers** and sends each one only after you've answered that product.
- **The player id** is a random id kept in `localStorage`, plus an HTTP-only cookie. No accounts at launch. An optional account later, to keep your streak across devices.
- **One attempt per day is stored on the server.** A refresh continues where you stopped, and an answer can't be sent twice.
- **Basic anti-cheat:** a limit on requests per IP, answers faster than 400 ms are thrown out, and guesses beyond 50× the target are left out of the crowd price.

### 1.2 Real crowd
- Every guess is stored. The crowd price is the formula you already have (median, trimmed mean and mode averaged), computed from real guesses.
- **Mixing bots with real players:** until a product has 200 real guesses, add bots, and weight them less as real guesses come in: `bot weight = max(0, 1 − realCount/200)`. On a slow day the game still works. On a busy day it's all real players.
- **"You beat X%"** is computed against everyone who played today. The server keeps a sorted score histogram per day, so the percentile is instant.
- **Fake-product crowd price at the moment you answer:** the early players set the price for later ones. That's fine; it works like Krillion. The final results freeze at midnight UTC, and the game says "results still moving" until then.

### 1.3 One day for everyone
- **Switch the day to UTC midnight** (or a fixed time zone), so the whole world plays the same day. That's what lets people compare results and talk about them.
- Remove "Play all products". Past days unlock only after they're over.
- **Practice mode** uses its own pool of products that never appear in the daily game.

### 1.4 Rules changes
- **5 products a day** (2 or 3 real, never always the same split). Long enough to feel like a game, short enough for a bus stop: about 3 minutes.
- **The call becomes a confidence bet:** after real or fake, choose *Sure* or *Maybe*. Sure: +75 right, −25 wrong. Maybe: +40 right, 0 wrong. It adds a decision and makes better stories ("I was SURE it was fake").
- **Price input:** a **log-scale slider** ($1 to $1,000) that you can fine-tune by typing. One thumb, fast on a phone. **The timer starts once the slider appears** and lasts 25 seconds.
- **The last product of each day is the "Big Ticket":** double points and a more expensive item (over $200). It ends the day with tension.
- **Write real and fake descriptions the same way:** 1 or 2 plain sentences, like a store listing, with no jokes. The strangeness of the product should be the only clue.

---

## Stage 2: a modern feel (design)

### 2.1 Visual direction
Keep the price-tag idea and cobalt store wall, but make it look finished:
- **Product card:** a large square picture on top, the tag below. Pictures for **every** product, in **one style for all**, so a picture never gives the answer away. The best option is clean studio photos on a plain background: shoot or edit real products into the same style, and generate fakes in exactly that style. Always check the fake pictures don't show real brands.
- **A mobile-first layout** that fills the screen like an app, with the thumb zone at the bottom: buttons and the slider sit low.
- **Real/fake buttons that swipe:** swipe right for real, left for fake, or tap. Swipe feels great on a phone.

### 2.2 The reveal, the moment people remember
In order, about 3 seconds in total:
1. The tag shakes, and the **REAL / FAKE** stamp slams down (sound + vibration).
2. **Every player's dot falls** onto the price strip and forms a small bell curve (a histogram, not scattered dots).
3. The target price **counts up** to its value, like a slot machine.
4. Your marker drops onto it, and points fly into the score in the top bar.
5. One line of stats: "**71% of players were fooled**" / "You were closer than 88% of players".

### 2.3 Polish
- Sounds: stamp, coin, tick in the last 5 seconds, a cash register at the end. A mute button, off by default the first time.
- Vibration (`navigator.vibrate`) on the stamp and wrong answers, on Android.
- Small animations on every press. Respect `prefers-reduced-motion`.
- A PWA: icon, works offline for past days, "Add to home screen".
- Load fast: under 100 KB without pictures, pictures in WebP/AVIF, the next product's picture loaded in advance.

### 2.4 End screen
- A **share card picture** (made in the browser with a canvas, 1080×1350) with your score, the 5 results and the most surprising product: made for Instagram stories and TikTok. Plus the text version for chats:
  ```
  Fair Price #12 🏷️
  ✅🟩 ✅🟨 ❌🟥 ✅🟩 💥🟩
  612/750 · top 9%
  fooled by: Karaoke Shower Head
  fairprice.gg
  ```
- **"Today's craziest"** card: the product that fooled the most players, with its real price and store link.
- **A countdown** to the next game.

---

## Stage 3: reasons to come back

- **Streak:** days in a row played, with a 🔥 on the share line. One **streak freeze** per week.
- **Stats screen:** games played, % right calls, average price error ("you're usually 23% too low"), a chart of your scores.
- **Titles** from your play style, e.g. "Bargain Hunter" (always too low), "Big Spender", "Lie Detector" (90%+ right calls). They're free, funny and easy to share.
- **Leagues with friends:** create a league, share the link, see a weekly table. No accounts needed: the league is a link plus the player ids.
- **Weekly "Big Ticket Sunday":** 5 expensive products, with larger numbers and bigger mistakes.
- Notifications later: a PWA push ("New products are up"), opt-in only.

---

## Content: the thing that runs out first

- **Target:** 300 checked products before launch (60 days of 5), then add about 40 a week.
- **Real products:** search Amazon, Etsy, TikTok Shop, Kickstarter, Japanese gadget shops and novelty sites. For each, store the price, store, link, date checked and a picture. Check prices again before the product's day; prices change.
- **Fake products:** write them to sound as believable as the real ones. A good fake is something that *should* exist. Search for each one, as you already do.
- **An admin page** (a protected page on the Worker): add a product, upload a picture, mark it checked, plan the days, and see each product's "fooled %" once it has been played.
- **Make the difficulty move up and down within the week:** use the "fooled %" from players to rate products. Mondays easy, Fridays hard.
- **Prices by country:** show the price in the player's currency (an exchange rate, with "≈"), and if possible a local store for real products. Score against the original price converted.

---

## Stage 4: launch

**Before launch**
- A short domain (e.g. fairprice.gg, or whatever is free) and a landing page that *is* the game, with no sign-up page in front of it.
- Privacy-friendly analytics (Plausible, or Cloudflare Web Analytics): daily players, games finished, shares, day-1 / day-7 return.
- 20 to 50 friends test for 2 weeks. Watch where they stop and which products fool them.
- A legal page: product names and store links are used to describe the product, no affiliation is claimed; pictures of real products are your own or licensed.

**Launch**
- **Short videos:** "Real or fake? This costs $399" clips with the reveal at the end. A product a day, posted where people scroll (TikTok, Reels, Shorts).
- **Reddit:** r/WebGames, r/InternetIsBeautiful, and daily-game communities.
- **Streamers:** send the game to small and mid-size streamers who play daily web games, with a "streamer mode" (hides the answers from the stream until the reveal, bigger text).
- **Measure:** if fewer than 25% of new players come back the next day, fix the game before spending more on growth.

**Money (later, optional):** a paid "unlimited" practice mode and themed packs (Japan gadgets, As Seen On TV, luxury), like Krillion's extras. Affiliate links on real products (marked as such) are an easy extra. The daily game stays free.

---

## Stage 5: Pitch Party (live party mode)

A party game for 3 to 10 players with a room code, in the spirit of Shark Tank pitches, Gartic-style rounds, and the Nonsense Tank idea. **This is what streamers and friend groups will play.** Build it after the daily game is solid, because it's much bigger.

### How a game goes (about 20 minutes)
1. **Lobby:** the host makes a room, friends join with a 4-letter code or link. Settings: number of players, pitch time, AI tools on or off, family-friendly mode.
2. **Draw a product:** each player gets an absurd product (from the fake pool) or picks 1 of 3. *Optional twist:* the products come from the other players (each writes one, then they're passed around, Gartic-style).
3. **Build the pitch (5 minutes):** each player builds a deck of up to **5 slides** in a simple editor:
   - Slide templates: *The problem* · *The product* · *How it works* · *Reviews* · *Price and offer*
   - Text, stickers, and pictures
   - **AI tools:** generate a product mockup / advert picture from a prompt, and generate **in-game customer reviews** (clearly fictional, styled as part of the deck: names are made up, and a "PITCH PARTY" mark appears on them)
   - A price tag the player sets
4. **Pitch (2 minutes each):** one player at a time presents. The **presenter flips the slides**, and everyone sees them live (synced through the server; no screen sharing needed). Optional voice: players are usually on Discord or in the same room, so in-game voice isn't needed at first. While presenting:
   - The audience **sends reactions** (🔥 😂 🤯 💀 💸), which fly up across the slide
   - A **hype meter** on the side fills up with reactions
   - **Investments:** each audience member has 1,000 coins for the whole game and can invest any amount in the current pitch, live. Investing early (in the first 30 seconds) earns a bonus multiplier if that pitch ends up in the top 3.
   - **A rating 1-10** in the sidebar, which can change until the pitch ends
5. **Results:** a reveal for each pitch: coins raised, average rating, hype peak. Awards: 💰 *Most funded* · 🔥 *Most hype* · 🧠 *Best idea* (rating) · 📈 *Best investor* (whoever backed the winners earliest).
6. **Final score** = coins raised + rating × 100 + hype points + investment return. One winner, plus the awards.
7. **Share:** the winning deck can be exported as a picture or short video, and optionally submitted to the Pitch Board.

### Technical
- **Real-time:** Cloudflare Durable Objects + WebSockets: one Durable Object per room holds the state (players, slides, current slide, reactions, coins). The same platform as the daily game.
- **The slide editor:** fixed templates and simple drag-and-drop, not a free canvas. Easier to build and better on a phone.
- **AI pictures and reviews:** through an image model and a text model on the server. A **limit per player per game** (e.g. 4 pictures) to control costs. All prompts and results go through **moderation** (no real people, brands, sexual or hateful content). The family-friendly mode is on by default.
- **Reports and kicks:** the host can kick a player and hide a slide.

### Why it fits Fair Price
It uses the same product pool and the same humour. The best pitches go to the Pitch Board, and the best products on the Pitch Board can become the daily game's fake products. A loop: **play daily → play with friends → your product appears in the daily game**.

---

## Stage 6: Pitch Board (later)

- Anyone can **submit a pitch** (one product + up to 5 slides, from Pitch Party or the editor alone).
- **Daily and weekly boards:** players upvote and invest pretend coins in pitches. Ranked by votes and coins invested that day or week.
- **Investing works like Nonsense Tank:** coins invested early in a pitch that becomes popular are worth more at the end of the week. Everyone gets 1,000 coins a week.
- **Rewards:** the weekly winner's product becomes a fake in the daily game ("Pitched by @name").
- **Moderation is required before opening:** automatic filtering + a report button + your review of anything that gets to the top. Only start once the daily game has enough players (several thousand a day), because a board with 10 players is empty.

---

## Order of work

| # | Work | Rough size |
|---|---|---|
| 1 | ~~Stage 0 fixes: remove "Play all", lock future days, save progress mid-game~~ (done 5 Dec 2026) | small |
| 2 | ~~Backend + real crowd + one attempt per day~~ (built 5 Dec 2026, waiting to deploy) | medium |
| 3 | ~~New rules: 5 products, confidence bet, slider, Big Ticket~~ (built 5 Dec 2026) | medium |
| 4 | Pictures for all products + new card design (placeholder: Fluent 3D emoji in one style, 5 Dec 2026; real photos still to do) | medium (mostly content) |
| 5 | ~~The reveal animation, sound, vibration~~ (built 5 Dec 2026) | medium |
| 6 | ~~Share card picture, streaks, stats, countdown~~ (built 5 Dec 2026; friend leagues still to do) | medium |
| 7 | 300 products + admin page | large (ongoing) |
| 8 | Friends test → launch | 2 to 3 weeks |
| 9 | Pitch Party | large |
| 10 | Pitch Board | medium, after the player base exists |
