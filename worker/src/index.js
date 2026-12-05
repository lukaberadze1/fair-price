/* Fair Price API: a Cloudflare Worker with a D1 database.
   The answers live only here. A player gets a product's answer after they've answered it,
   and each player gets one attempt per day, stored on the server.

   GET  /api/today        today's products without answers, plus this player's progress (header X-Player)
   POST /api/player       a new player id (limited per IP per day)
   POST /api/call         {day, idx, call, sure}  real or fake, Sure or Maybe; starts that product's price timer
   POST /api/answer       {day, idx, guess}       the price; returns the reveal for that product only
   GET  /api/day/:n       a past day with every answer, for practice (only once that day is over)
   GET  /api/me           streak, stats, title and history for this player
   /api/ai/*              AI pitch, slide, picture and app-mockup tools (src/ai/index.js)
*/
import * as daily from "./daily.js";
import { HttpError, json, limit, body } from "./util.js";
import { dayNum } from "./game.js";
import { aiRoute } from "./ai/index.js";

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, {status: 204, headers: cors});
    try {
      await limit(env, req);
      const res = await route(req, env);
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    } catch (e) {
      if (e instanceof HttpError) return json({error: e.message}, e.status, cors);
      console.error(e);
      return json({error: "Server error"}, 500, cors);
    }
  },
};

function corsHeaders(req, env) {
  const origin = req.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return ok ? {"access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    "access-control-allow-headers": "content-type, x-player, authorization", "access-control-max-age": "86400", "vary": "origin"} : {"vary": "origin"};
}

async function route(req, env) {
  const url = new URL(req.url), path = url.pathname, m = req.method;
  if (m === "GET" && path === "/api/today") return daily.today(req, env);
  if (m === "POST" && path === "/api/player") return daily.newPlayer(req, env);
  if (m === "POST" && path === "/api/call") return daily.call(req, env);
  if (m === "POST" && path === "/api/answer") return daily.answer(req, env);
  if (m === "GET" && path === "/api/me") return daily.me(req, env);
  const d = path.match(/^\/api\/day\/(\d{1,6})$/);
  if (m === "GET" && d) return daily.pastDay(req, env, +d[1]);
  if (path.startsWith("/api/ai/")) {
    const r = await aiRoute(req, env, path, {player: daily.player, json, HttpError, readBody: body, dayNum});
    if (r) return r;
  }
  throw new HttpError(404, "Not found");
}
