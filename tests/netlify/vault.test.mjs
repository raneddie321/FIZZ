// Connections that belong to the account (netlify/lib/vault.mjs): saved from a browser's cookies, given to another
// device signed in as the same user, saved when a function sets them, removed when it clears them, never readable.
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";

process.env.FIZZ_SECRET = "test-secret-for-vault-0123456789abcdef";
process.env.CLERK_SECRET_KEY = "sk_test_x";
process.env.KV_REST_API_URL = "https://kv.test";
process.env.KV_REST_API_TOKEN = "t";
const kv = await import("../../netlify/lib/kv.mjs");
const { seal, unseal } = await import("../../netlify/lib/util.mjs");
const { vaultIn, vaultOut } = await import("../../netlify/lib/vault.mjs");
const { route } = await import("../../netlify/lib/vercel-adapter.mjs");

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith("https://kv.test/pipeline")) {
    delete process.env.KV_REST_API_URL;
    try { return new Response(JSON.stringify((await kv.redis(JSON.parse(init.body))).map((result) => ({ result })))); }
    finally { process.env.KV_REST_API_URL = "https://kv.test"; }
  }
  if (u.includes("jwks")) return new Response(JSON.stringify({ keys: [jwk] }));
  if (u.endsWith("/sign_in_tokens")) { const b = JSON.parse(init.body); return new Response(JSON.stringify({ token: `ticket-for-${b.user_id}-${b.expires_in_seconds}` })); }
  return realFetch(url, init);
};
const token = (sub) => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b({ alg: "RS256", kid: "k1" }), body = b({ sub, exp: Math.floor(Date.now() / 1000) + 300, azp: "https://fizz.test" });
  return `${head}.${body}.${createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey).toString("base64url")}`;
};
const GH = seal({ t: "gho_SECRET", label: "eddie" });

// 1. A browser that has GitHub connected (cookie) and is signed in: the connection is copied to the account.
let v = await vaultIn(new Request("https://fizz.test/api/status", { headers: { authorization: `Bearer ${token("user_a")}`, cookie: `fizz_gh=${GH}` } }));
assert.equal(v.uid, "user_a");
let [flat] = await kv.redis([["HGETALL", "fizz:u:user_a:conn"]]);
assert.deepEqual(flat, ["fizz_gh", GH], "copied to the account, still sealed");
assert.ok(!JSON.stringify(flat).includes("gho_SECRET"), "never stored readable");

// 2. The app (or another browser), same user, no cookie: the function sees the connection.
v = await vaultIn(new Request("https://fizz.test/api/github/repos", { headers: { authorization: `Bearer ${token("user_a")}` } }));
assert.match(v.req.headers.get("cookie"), new RegExp(`fizz_gh=${GH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
// Another user: nothing.
v = await vaultIn(new Request("https://fizz.test/api/github/repos", { headers: { authorization: `Bearer ${token("user_b")}` } }));
assert.equal(v.req.headers.get("cookie"), null);
// Not signed in: nothing.
v = await vaultIn(new Request("https://fizz.test/api/github/repos"));
assert.equal(v.uid, null);

// 3. A function connects Vercel (a big cookie in parts) and later disconnects GitHub: the account follows.
const VC = seal({ t: "x".repeat(5000) });
const res = new Response("{}");
res.headers.append("Set-Cookie", `fizz_vc=${VC.slice(0, 3600)}; Path=/; Max-Age=100; HttpOnly`);
res.headers.append("Set-Cookie", `fizz_vc_1=${VC.slice(3600)}; Path=/; Max-Age=100; HttpOnly`);
res.headers.append("Set-Cookie", "fizz_gh=; Path=/; Max-Age=0");
await vaultOut(res, { uid: "user_a" });
[flat] = await kv.redis([["HGETALL", "fizz:u:user_a:conn"]]);
const saved = Object.fromEntries(flat.reduce((a, x, i) => (i % 2 ? a : [...a, [x, flat[i + 1]]]), []));
assert.equal(saved.fizz_vc, VC, "the parts are joined into one sealed value");
assert.ok(unseal(saved.fizz_vc), "and it still opens");
assert.ok(!("fizz_gh" in saved), "disconnecting removes it from the account");

// 4. Through a real route: /api/status says Vercel is connected for the app, which has no cookies.
const status = route((await import("../../netlify/functions/status.mjs")).default, []);
let r = await status.GET(new Request("https://fizz.test/api/status", { headers: { authorization: `Bearer ${token("user_a")}` } }));
let j = await r.json();
assert.equal(j.connections.vercel.connected, true);
assert.equal(j.connections.github.connected, false);
assert.ok(!JSON.stringify(j).includes(VC.slice(0, 40)), "the sealed value never goes to the device");

// 5. A "connect" page opened from the app (?fizz_session=…): the provider's return is saved to that account.
r = await status.GET(new Request(`https://fizz.test/api/status?fizz_session=${token("user_c")}`));
const remember = r.headers.getSetCookie().find((c) => c.startsWith("fizz_vault_uid="));
assert.ok(remember && /HttpOnly/.test(remember) && /Max-Age=900/.test(remember));
const back = new Response("{}");
back.headers.append("Set-Cookie", `fizz_gh=${GH}; Path=/; Max-Age=100`);
v = await vaultIn(new Request("https://fizz.test/api/oauth/github/callback", { headers: { cookie: remember.split(";")[0] } }));
assert.equal(v.uid, "user_c", "the short-lived id says who it is");
await vaultOut(back, v);
[flat] = await kv.redis([["HGETALL", "fizz:u:user_c:conn"]]);
assert.deepEqual(flat, ["fizz_gh", GH]);

// 6. Signing in to the app: a session made in a browser tab becomes a one-time ticket for the app.
const ticket = (await import("../../netlify/functions/app-ticket.mjs")).default;
r = await ticket(new Request(`https://fizz.test/api/app-ticket?t=${token("user_a")}`));
assert.equal(r.status, 302);
assert.equal(r.headers.get("location"), "fizzapp://auth?ticket=ticket-for-user_a-120");
r = await ticket(new Request("https://fizz.test/api/app-ticket?t=forged.token.x"));
assert.equal(r.headers.get("location"), "https://fizz.test/app-auth.html?again=1", "a bad session goes back to sign in");

// On Vercel the small RanEddie ID endpoints share one function (api/account.mjs, ?fn=…).
const acct = await import("../../api/account.mjs");
r = await acct.GET(new Request(`https://fizz.test/api/account.mjs?fn=app-ticket&t=${token("user_a")}`));
assert.equal(r.headers.get("location"), "fizzapp://auth?ticket=ticket-for-user_a-120", "/api/app-ticket goes through api/account.mjs");

globalThis.fetch = realFetch;
console.log("Vault tests passed");
