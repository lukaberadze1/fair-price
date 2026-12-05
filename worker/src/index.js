/* Fair Price API: a Cloudflare Worker with a D1 database.
   The answers live only here. A player gets a product's answer after they've answered it,
   and each player gets one attempt per day, stored on the server.

   GET  /api/today        today's products without answers, plus this player's progress (header X-Player)
   POST /api/player       a new player id (limited per IP per day)
   POST /api/start        {day, idx}              shows a product: its 25-second price timer starts
   POST /api/answer       {day, idx, guess}       the price (nothing is revealed yet)
   POST /api/call         {day, idx, call, sure}  real or fake, Sure or Maybe; returns the reveal for that product only
   GET  /api/day/:n       a past day with every answer, for practice (only once that day is over)
   GET  /api/me           streak, stats, title and history for this player

   Nonsense Tank (accounts, boards, the coin market): see accounts.js, board.js and market.js.
   GET /api/config · POST /api/auth/{signup,login,logout,google} · GET|PUT /api/auth/me · POST /api/auth/{dob,rename}
   POST /api/media · GET /api/media/:key · GET|POST /api/posts · GET|DELETE /api/posts/:id
   POST /api/posts/:id/{vote,react,comment} · POST /api/comments/:id/{vote,pin,delete} · POST /api/report
   GET /api/admin/queue · POST /api/admin/:kind/:id · GET /api/admin/pics · GET|PUT|DELETE /api/admin/pic/:id (hand-made product pictures) · GET /api/users/:name
   GET /api/market/{portfolio,leaders} · POST /api/market/{buy,fade,sell,index,bond}
   GET /api/pic/:id       a product's picture (today's and past products only)
   Every 15 minutes the cron trigger moves prices (market.tick) and draws upcoming pictures (pics.warm).
   /api/ai/*              AI pitch, slide, picture and app-mockup tools (src/ai/index.js)
*/
import * as daily from "./daily.js";
import * as acc from "./accounts.js";
import * as board from "./board.js";
import * as market from "./market.js";
import * as pics from "./pics.js";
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
  async scheduled(event, env, ctx) {
    ctx.waitUntil(market.tick(env));
    ctx.waitUntil(pics.warm(env));
  },
};

function corsHeaders(req, env) {
  const origin = req.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return ok ? {"access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    "access-control-allow-headers": "content-type, x-player, x-mode, authorization", "access-control-max-age": "86400", "vary": "origin"} : {"vary": "origin"};
}

async function route(req, env) {
  const url = new URL(req.url), path = url.pathname, m = req.method;
  if (m === "GET" && path === "/api/today") return daily.today(req, env);
  if (m === "POST" && path === "/api/player") return daily.newPlayer(req, env);
  if (m === "POST" && path === "/api/start") return daily.start(req, env);
  if (m === "POST" && path === "/api/call") return daily.call(req, env);
  if (m === "POST" && path === "/api/answer") return daily.answer(req, env);
  if (m === "GET" && path === "/api/me") return daily.me(req, env);
  const d = path.match(/^\/api\/day\/(\d{1,6})$/);
  if (m === "GET" && d) return daily.pastDay(req, env, +d[1]);
  if (path === "/api/config" && m === "GET") return acc.config(env);
  const pm = path.match(/^\/api\/pic\/([\w-]{1,40})$/);
  if (pm && m === "GET") return pics.pic(req, env, pm[1]);
  if (path.startsWith("/api/auth/")) return authRoute(req, env, path.slice(10), m);
  if (path.startsWith("/api/market/")) return marketRoute(req, env, path.slice(12), m);
  if (path === "/api/media" && m === "POST") return board.upload(req, env);
  let x;
  if ((x = path.match(/^\/api\/media\/([\w.]{1,40})$/)) && m === "GET") return board.media(req, env, x[1]);
  if (path === "/api/posts") {
    if (m === "GET") return board.feed(req, env);
    if (m === "POST") return board.createPost(req, env);
  }
  if ((x = path.match(/^\/api\/posts\/([\w-]{1,40})$/))) {
    if (m === "GET") return board.post(req, env, x[1]);
    if (m === "DELETE") return board.deletePost(req, env, x[1]);
  }
  if ((x = path.match(/^\/api\/posts\/([\w-]{1,40})\/(vote|react|comment)$/)) && m === "POST") return board[x[2]](req, env, x[1]);
  if ((x = path.match(/^\/api\/comments\/([\w-]{1,40})\/(vote|pin|delete)$/)) && m === "POST") return board.commentAction(req, env, x[1], x[2]);
  if (path === "/api/report" && m === "POST") return board.report(req, env);
  if (path === "/api/admin/queue" && m === "GET") return board.adminQueue(req, env);
  if (path === "/api/admin/pics" && m === "GET") return pics.adminList(req, env);
  if ((x = path.match(/^\/api\/admin\/pic\/([\w-]{1,40})$/))) {
    if (m === "GET") return pics.adminGet(req, env, x[1]);
    if (m === "PUT" || m === "POST") return pics.adminPut(req, env, x[1]);
    if (m === "DELETE") return pics.adminDelete(req, env, x[1]);
  }
  if ((x = path.match(/^\/api\/admin\/(\w{1,20})\/([\w-]{1,40})$/)) && m === "POST") return board.adminAction(req, env, x[1], x[2]);
  if ((x = path.match(/^\/api\/users\/([a-z0-9_]{3,20})$/)) && m === "GET") return board.user(req, env, x[1]);
  if (path.startsWith("/api/ai/")) {
    const r = await aiRoute(req, env, path, {player: daily.player, json, HttpError, readBody: body, dayNum, account: acc.account});
    if (r) return r;
  }
  throw new HttpError(404, "Not found");
}

function authRoute(req, env, what, m) {
  if (m === "POST" && ["signup", "login", "logout", "google", "rename"].includes(what)) return acc[what](req, env);
  if (what === "me" && m === "GET") return acc.me(req, env);
  if (what === "me" && m === "PUT") return acc.updateMe(req, env);
  if (what === "dob" && m === "POST") return acc.setDob(req, env);
  throw new HttpError(404, "Not found");
}
function marketRoute(req, env, what, m) {
  if (m === "GET" && what === "portfolio") return market.portfolio(req, env);
  if (m === "GET" && what === "leaders") return market.leaders(req, env);
  if (m === "POST" && ["buy", "fade", "sell", "index", "bond"].includes(what)) return market[what](req, env);
  throw new HttpError(404, "Not found");
}
