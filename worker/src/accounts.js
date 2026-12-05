/* Optional accounts: username + password (email optional), or Google.
   The daily game works without one; an account carries your streak across devices and lets you post,
   comment, vote and trade on the Nonsense Tank boards. */
import { HttpError, json, body, sha, randomId } from "./util.js";
import { player as playerFromHeader } from "./daily.js";

const USER = /^[a-z0-9_]{3,20}$/;
const ITER = 25000;   // PBKDF2 rounds: kept modest for the Workers free plan's CPU limit; stored per hash so it can be raised later
const SESSION_DAYS = 60;
const AVATARS = ["1f9d1","1f469","1f468","1f9d4","1f475","1f474","1f47d","1f916","1f984","1f438","1f43c","1f98a","1f414","1f355","1f952","1f9e6"];

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
async function pbkdf2(pass, salt, iter) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt, iterations: iter}, k, 256));
}
async function hashPass(pass) { const salt = crypto.getRandomValues(new Uint8Array(16)); return `pbkdf2$${ITER}$${hex(salt)}$${await pbkdf2(pass, salt, ITER)}`; }
async function checkPass(pass, stored) {
  if (!stored) return false;
  const [, iter, salt, h] = stored.split("$");
  const got = await pbkdf2(pass, unhex(salt), +iter);
  let diff = got.length ^ h.length; for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return diff === 0;
}

/* ---------------- sessions ---------------- */
export async function account(req, env, required = true) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer ([0-9a-f]{64})$/);
  if (m) {
    const a = await env.DB.prepare("SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account WHERE s.token_hash = ? AND s.expires_at > ?").bind(await sha(m[1]), Date.now()).first();
    if (a) { if (a.role === "banned") throw new HttpError(403, "This account is banned."); return a; }
  }
  if (required) throw new HttpError(401, "Sign in first.");
  return null;
}
async function newSession(env, acc) {
  const token = randomId(32), now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (token_hash, account, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(await sha(token), acc, now, now + SESSION_DAYS * 864e5).run();
  return token;
}
export const publicAccount = a => a && ({id: a.id, username: a.username, display: a.display, avatar: a.avatar, bio: a.bio, created_at: a.created_at, role: a.role === "admin" ? "admin" : undefined});
const meOut = a => ({...publicAccount(a), email: a.email || "", google: !!a.google, hasPassword: !!a.pass, adult: !!a.adult, dobSet: !!a.dob, player: a.player});

/* The device's anonymous player joins the account: the first one becomes the account's main player,
   so the streak and stats follow you to other devices. */
async function linkPlayer(req, env, a) {
  const pid = await playerFromHeader(req, env, false);
  if (pid) await env.DB.prepare("UPDATE players SET account = ? WHERE id = ? AND account IS NULL").bind(a.id, pid).run();
  if (!a.player && pid) { await env.DB.prepare("UPDATE accounts SET player = ? WHERE id = ?").bind(pid, a.id).run(); a.player = pid; }
  return a;
}
function cleanName(s) { return String(s || "").trim().toLowerCase(); }
function checkUsername(u) { if (!USER.test(u)) throw new HttpError(400, "Usernames are 3 to 20 letters, numbers or _."); }
function checkPassword(p) { if (typeof p !== "string" || p.length < 8 || p.length > 200) throw new HttpError(400, "Passwords need at least 8 characters."); }
function checkEmail(e) { if (e && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e)) throw new HttpError(400, "That email doesn't look right."); }

export async function signup(req, env) {
  const b = await body(req), u = cleanName(b.username), email = String(b.email || "").trim() || null;
  checkUsername(u); checkPassword(b.password); checkEmail(email);
  if (await env.DB.prepare("SELECT 1 FROM accounts WHERE username = ?").bind(u).first()) throw new HttpError(409, "That username is taken.");
  const a = {id: randomId(), username: u, display: String(b.display || u).trim().slice(0, 30) || u, pass: await hashPass(b.password), email,
    avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)], created_at: Date.now(), player: null};
  await env.DB.prepare("INSERT INTO accounts (id, username, display, pass, email, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(a.id, a.username, a.display, a.pass, a.email, a.avatar, a.created_at).run();
  const full = await linkPlayer(req, env, await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(a.id).first());
  return json({token: await newSession(env, a.id), me: meOut(full)});
}
export async function login(req, env) {
  const b = await body(req), u = cleanName(b.username);
  const a = await env.DB.prepare("SELECT * FROM accounts WHERE username = ? OR (email IS NOT NULL AND lower(email) = ?)").bind(u, u).first();
  if (!a || !(await checkPass(String(b.password || ""), a.pass))) throw new HttpError(401, "Wrong username or password.");
  if (a.role === "banned") throw new HttpError(403, "This account is banned.");
  await linkPlayer(req, env, a);
  return json({token: await newSession(env, a.id), me: meOut(a)});
}
export async function logout(req, env) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer ([0-9a-f]{64})$/);
  if (m) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha(m[1])).run();
  return json({ok: true});
}
export async function me(req, env) { return json({me: meOut(await account(req, env))}); }
export async function updateMe(req, env) {
  const a = await account(req, env), b = await body(req);
  const display = b.display != null ? String(b.display).trim().slice(0, 30) : a.display;
  const bio = b.bio != null ? String(b.bio).trim().slice(0, 160) : a.bio;
  const avatar = b.avatar != null && AVATARS.includes(b.avatar) ? b.avatar : a.avatar;
  const email = b.email != null ? (String(b.email).trim() || null) : a.email;
  checkEmail(email);
  if (!display) throw new HttpError(400, "Your name can't be empty.");
  let pass = a.pass;
  if (b.password) { checkPassword(b.password); if (a.pass && !(await checkPass(String(b.oldPassword || ""), a.pass))) throw new HttpError(401, "Your current password is wrong."); pass = await hashPass(b.password); }
  await env.DB.prepare("UPDATE accounts SET display = ?, bio = ?, avatar = ?, email = ?, pass = ? WHERE id = ?").bind(display, bio, avatar, email, pass, a.id).run();
  return json({me: meOut({...a, display, bio, avatar, email, pass})});
}
/* 18+: the person enters a date of birth. No third-party check at this stage (Luka's call, 5 Dec 2026). */
export async function setDob(req, env) {
  const a = await account(req, env), b = await body(req), d = String(b.dob || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d))) throw new HttpError(400, "Enter your date of birth.");
  if (a.dob && a.dob !== d) throw new HttpError(409, "Your date of birth is already set.");
  const born = new Date(d + "T00:00:00Z"), now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  if (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate())) age--;
  if (age > 120 || age < 0) throw new HttpError(400, "That date doesn't look right.");
  const adult = age >= 18 ? 1 : 0;
  await env.DB.prepare("UPDATE accounts SET dob = ?, adult = ? WHERE id = ?").bind(d, adult, a.id).run();
  return json({me: meOut({...a, dob: d, adult})});
}

/* ---------------- Google sign-in (Google Identity Services ID token) ---------------- */
let jwks = null, jwksAt = 0;
async function googleKeys() {
  if (jwks && Date.now() - jwksAt < 36e5) return jwks;
  const r = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  jwks = (await r.json()).keys; jwksAt = Date.now();
  return jwks;
}
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0));
async function verifyGoogle(token, clientId) {
  const [h, p, s] = String(token).split(".");
  if (!s) throw new HttpError(400, "Bad Google sign-in.");
  const head = JSON.parse(new TextDecoder().decode(b64url(h))), claims = JSON.parse(new TextDecoder().decode(b64url(p)));
  const jwk = (await googleKeys()).find(k => k.kid === head.kid);
  if (!jwk || head.alg !== "RS256") throw new HttpError(400, "Bad Google sign-in.");
  const key = await crypto.subtle.importKey("jwk", jwk, {name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"}, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(h + "." + p));
  if (!ok || claims.aud !== clientId || !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) || claims.exp * 1000 < Date.now())
    throw new HttpError(401, "Google sign-in didn't check out. Try again.");
  return claims;
}
export async function google(req, env) {
  if (!env.GOOGLE_CLIENT_ID) throw new HttpError(404, "Google sign-in isn't set up yet.");
  const b = await body(req), c = await verifyGoogle(b.credential, env.GOOGLE_CLIENT_ID);
  let a = await env.DB.prepare("SELECT * FROM accounts WHERE google = ?").bind(c.sub).first();
  let isNew = false;
  if (!a) {
    // a new account; the username comes from the email and can be changed later in settings
    let base = cleanName((c.email || "player").split("@")[0]).replace(/[^a-z0-9_]/g, "").slice(0, 16) || "player";
    if (base.length < 3) base = base + "_fp";
    let u = base;
    for (let i = 0; await env.DB.prepare("SELECT 1 FROM accounts WHERE username = ?").bind(u).first(); i++) u = base + Math.floor(Math.random() * 9000 + 1000);
    const id = randomId();
    await env.DB.prepare("INSERT INTO accounts (id, username, display, email, google, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, u, String(c.given_name || c.name || u).slice(0, 30), c.email_verified ? c.email : null, c.sub, AVATARS[Math.floor(Math.random() * AVATARS.length)], Date.now()).run();
    a = await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first();
    isNew = true;
  }
  if (a.role === "banned") throw new HttpError(403, "This account is banned.");
  await linkPlayer(req, env, a);
  return json({token: await newSession(env, a.id), me: meOut(a), isNew});
}
export async function rename(req, env) {
  const a = await account(req, env), b = await body(req), u = cleanName(b.username);
  checkUsername(u);
  if (u !== a.username && await env.DB.prepare("SELECT 1 FROM accounts WHERE username = ?").bind(u).first()) throw new HttpError(409, "That username is taken.");
  await env.DB.prepare("UPDATE accounts SET username = ? WHERE id = ?").bind(u, a.id).run();
  return json({me: meOut({...a, username: u})});
}
export async function profile(req, env, username) {
  const a = await env.DB.prepare("SELECT * FROM accounts WHERE username = ?").bind(cleanName(username)).first();
  if (!a || a.role === "banned") throw new HttpError(404, "No one by that name.");
  return a;
}
export const config = env => json({google: env.GOOGLE_CLIENT_ID || null, avatars: AVATARS}, 200, {"cache-control": "public, max-age=300"});
