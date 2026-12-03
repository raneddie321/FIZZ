// Connections that belong to the RanEddie ID account, not to one browser (docs/sync.md → Connections).
// Every server call passes through here (vercel-adapter route()):
//   • in:  the signed-in user's sealed connections are added to the request as the cookies the functions already read,
//          when this browser / the app doesn't have them — so GitHub, Vercel, Canva, Shopify and the apps work on
//          every device the user signs in on, with no change to each function;
//   • out: a connection a function saves or clears (Set-Cookie) is saved to / removed from the account too; one the
//          browser already had is copied to the account the first time it's seen (the move from cookies).
// Values stay sealed (AES-256-GCM, FIZZ_SECRET) exactly as in the cookies; they never go back to the app, into logs or
// into RanEddie ID. Without Upstash Redis or FIZZ_SECRET nothing changes: cookies only, as before.
import { kvConfigured, redis } from "./kv.mjs";
import { secretConfigured, seal, unseal } from "./util.mjs";
import { clerkConfigured, sessionUser } from "./clerk.mjs";

const BASES = /^(fizz_(?:gh|vc|cv|sh)|fizz_cx_[a-z0-9_-]{1,40})$/;
const PART = /^(.+)_([1-3])$/;
const UID_COOKIE = "fizz_vault_uid";
const key = (uid) => `fizz:u:${uid}:conn`;
const on = () => kvConfigured() && secretConfigured() && clerkConfigured();

function cookies(header) {
  const out = new Map();
  for (const part of String(header || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1));
  }
  return out;
}
/** name → full sealed value, joining the big-cookie parts (name, name_1 … name_3). */
function connectionsIn(jar) {
  const out = {};
  for (const [name, v] of jar) if (BASES.test(name) && v) out[name] = v;
  for (const name of Object.keys(out)) for (let i = 1; i <= 3; i++) { const p = jar.get(`${name}_${i}`); if (!p) break; out[name] += p; }
  return out;
}

/** Who is calling: the RanEddie ID token (header, or Clerk's __session cookie), or a short-lived sealed id. */
async function whoIs(req, jar) {
  try {
    if (req.headers.get("authorization")) return await sessionUser(req);
    const session = jar.get("__session");
    if (session) {
      const uid = await sessionUser(new Request(req.url, { headers: { authorization: `Bearer ${session}` } }));
      if (uid) return uid;
    }
    // The app opens "connect" pages in a browser tab with ?fizz_session=<token>: the user is remembered for 15 minutes,
    // so the provider's return can be saved to the account.
    const fromUrl = new URL(req.url).searchParams.get("fizz_session");
    if (fromUrl) { const uid = await sessionUser(new Request(req.url, { headers: { authorization: `Bearer ${fromUrl}` } })); if (uid) return uid; }
    const sealed = unseal(jar.get(UID_COOKIE));
    if (sealed?.uid && sealed.exp > Date.now()) return sealed.uid;
  } catch {}
  return null;
}

/** → { req (maybe with the account's connections added), uid, had } */
export async function vaultIn(req) {
  if (!on()) return { req, uid: null };
  const jar = cookies(req.headers.get("cookie"));
  const uid = await whoIs(req, jar);
  if (!uid) return { req, uid: null };
  const had = connectionsIn(jar);
  let saved = {};
  try {
    const [flat] = await redis([["HGETALL", key(uid)]]);
    for (let i = 0; i + 1 < (flat || []).length; i += 2) saved[flat[i]] = flat[i + 1];
  } catch { return { req, uid, had, saved: null }; }
  // Copy what this browser has and the account doesn't (yet) to the account — only values that really open.
  const move = Object.entries(had).filter(([n, v]) => saved[n] !== v && unseal(v));
  if (move.length) { await redis([["HSET", key(uid), ...move.flat()]]).catch(() => {}); for (const [n, v] of move) saved[n] = v; }
  const add = Object.entries(saved).filter(([n]) => !had[n]);
  if (!add.length && !new URL(req.url).searchParams.has("fizz_session")) return { req, uid, had, saved };
  const headers = new Headers(req.headers);
  headers.set("cookie", [req.headers.get("cookie"), ...add.map(([n, v]) => `${n}=${v}`)].filter(Boolean).join("; "));
  const init = { method: req.method, headers, signal: req.signal };
  if (!["GET", "HEAD"].includes(req.method)) { init.body = await req.arrayBuffer(); }
  return { req: new Request(req.url, init), uid, had, saved };
}

/** Saves to / removes from the account what the response set or cleared; remembers the user for a "connect" trip. */
export async function vaultOut(res, { uid, saved } = {}, req) {
  if (!uid || !on() || !res?.headers) return res;
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  const parts = {}, cleared = new Set();
  for (const line of set) {
    const [pair, ...attrs] = line.split(/;\s*/);
    const i = pair.indexOf("=");
    const name = pair.slice(0, i), value = pair.slice(i + 1);
    const gone = !value || attrs.some((a) => /^max-age=0$/i.test(a) || /^expires=thu, 01 jan 1970/i.test(a));
    const m = PART.exec(name);
    const base = m && BASES.test(m[1]) ? m[1] : BASES.test(name) ? name : null;
    if (!base) continue;
    if (m && base === m[1]) { if (!gone) (parts[base] ||= [])[Number(m[2])] = value; continue; }
    if (gone) cleared.add(base); else (parts[base] ||= [])[0] = value;
  }
  const put = Object.entries(parts).filter(([, p]) => p[0]).map(([n, p]) => [n, p.filter(Boolean).join("")]);
  const cmds = [];
  if (put.length) cmds.push(["HSET", key(uid), ...put.flat()]);
  const drop = [...cleared].filter((n) => !parts[n]?.[0]);
  if (drop.length) cmds.push(["HDEL", key(uid), ...drop]);
  if (cmds.length) await redis(cmds).catch((e) => console.error("[vault] couldn't save a connection to the account", e.message));
  // A "connect" page opened from the app: remember who it is for the provider's return.
  if (req && new URL(req.url).searchParams.has("fizz_session")) {
    const out = new Response(res.body, res);
    out.headers.append("Set-Cookie", `${UID_COOKIE}=${seal({ uid, exp: Date.now() + 15 * 60_000 })}; Path=/api; Max-Age=900; HttpOnly; Secure; SameSite=Lax`);
    return out;
  }
  return res;
}
