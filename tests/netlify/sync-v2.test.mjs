// Fizz sync v2 (docs/sync.md): merging rules, the store (versions, conflicts, tombstones, limits) and the endpoint,
// with two devices signed in as the same RanEddie ID user against the in-memory store.
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";

const core = await import("../../netlify/lib/sync-core.mjs");
const { textHash, fileHashes, mergeMessages, mergeChat, mergeProject, mergeSettings, conflictPath } = core;

// ---------- merging ----------
assert.equal(textHash("a"), textHash("a"));
assert.notEqual(textHash("a"), textHash("b"));
let msgs = mergeMessages([{ id: "1", at: 1, content: "hi" }, { id: "2", at: 3, content: "web" }], [{ id: "1", at: 1, content: "hi" }, { id: "3", at: 2, content: "app" }]);
assert.deepEqual(msgs.map((m) => m.id), ["1", "3", "2"], "the union of both devices' messages, in time order");
msgs = mergeMessages([{ id: "r", at: 5, content: "Half", pending: true }], [{ id: "r", at: 5, content: "Half an answer, finished" }]);
assert.equal(msgs[0].content, "Half an answer, finished", "the finished copy of a message wins");
let ch = mergeChat({ id: "c", title: "Old", updated: 1, messages: [{ id: "1", at: 1 }] }, { id: "c", title: "New", updated: 2, messages: [{ id: "2", at: 2 }] });
assert.equal(ch.title, "New");
assert.equal(ch.messages.length, 2);
assert.equal(conflictPath("src/app.js", {}), "src/app (other device).js");
assert.equal(conflictPath(".env", {}), ".env (other device)");
assert.equal(conflictPath("a.txt", { "a (other device).txt": "x" }), "a (other device 2).txt");

const base = fileHashes({ "a.txt": "A", "b.txt": "B", "c.txt": "C", "d.txt": "D" });
let r = mergeProject(
  { name: "P", files: { "a.txt": "A", "b.txt": "B-web", "c.txt": "C-web", "d.txt": "D", "web.txt": "W" }, chats: [{ id: "x", messages: [{ id: "1", at: 1 }] }], remote: { owner: "me", repo: "r" } },
  { name: "P", files: { "a.txt": "A-app", "b.txt": "B", "c.txt": "C-app", "app.txt": "N" }, chats: [{ id: "x", messages: [{ id: "2", at: 2 }] }, { id: "y", messages: [] }] },
  base,
);
assert.equal(r.data.files["a.txt"], "A-app", "only the app changed it: the app's");
assert.equal(r.data.files["b.txt"], "B-web", "only the web changed it: the web's");
assert.equal(r.data.files["c.txt"], "C-app", "both changed it: this device's…");
assert.equal(r.data.files["c (other device).txt"], "C-web", "…and the other one kept as a copy");
assert.deepEqual(r.conflicts, ["c (other device).txt"]);
assert.ok(!("d.txt" in r.data.files), "deleted on one side, unchanged on the other: deleted");
assert.equal(r.data.files["web.txt"], "W");
assert.equal(r.data.files["app.txt"], "N");
assert.equal(r.data.chats.find((c) => c.id === "x").messages.length, 2, "project chats merge by message");
assert.equal(r.data.chats.length, 2);
assert.deepEqual(r.data.remote, { owner: "me", repo: "r" }, "a GitHub link is never lost");
r = mergeProject({ files: { "a.txt": "changed on web" } }, { files: {} }, fileHashes({ "a.txt": "old" }));
assert.equal(r.data.files["a.txt"], "changed on web", "deleted here, changed there: the change wins");
const st = mergeSettings({ theme: "dark", model: "a", _at: { theme: 5, model: 9 } }, { theme: "light", model: "b", _at: { theme: 7, model: 3 } });
assert.deepEqual([st.theme, st.model], ["light", "a"], "settings: per field, the newer write");

// ---------- the store ----------
process.env.FIZZ_SECRET = "test-secret-for-sync-0123456789abcdef";
const kv = await import("../../netlify/lib/kv.mjs");
kv.resetMemoryStore();
const store = await import("../../netlify/lib/data-store.mjs");
const U = "user_one";
let c = await store.changes(U, 0);
assert.deepEqual(c, { v: 0, items: [] });
let w = await store.put(U, { id: "c-1", name: "Hello", base: 0, data: { id: "1", title: "Hello", messages: [{ id: "m1", at: 1, content: "hi" }] } });
assert.ok(w.ok && w.v === 1 && !w.merged);
c = await store.changes(U, 0);
assert.deepEqual(c.items.map((i) => [i.id, i.kind, i.v]), [["c-1", "chat", 1]]);
assert.deepEqual((await store.changes(U, 1)).items, [], "nothing new after the cursor");
// Device B, still on version 1, adds a message while device A added another: merged, nothing lost.
w = await store.put(U, { id: "c-1", base: 1, data: { id: "1", title: "Hello", messages: [{ id: "m1", at: 1, content: "hi" }, { id: "m2", at: 2, content: "from A" }] } });
assert.equal(w.v, 2);
w = await store.put(U, { id: "c-1", base: 1, data: { id: "1", title: "Hello", messages: [{ id: "m1", at: 1, content: "hi" }, { id: "m3", at: 3, content: "from B" }] } });
assert.ok(w.merged && w.v === 3);
assert.deepEqual(w.data.messages.map((m) => m.id), ["m1", "m2", "m3"]);
assert.deepEqual((await store.get(U, "c-1")).data.messages.map((m) => m.id), ["m1", "m2", "m3"]);
// Big items are split across keys and read back whole.
const big = "x".repeat(1_600_000);
w = await store.put(U, { id: "p-big", name: "Big", base: 0, data: { name: "Big", files: { "big.txt": big }, chats: [] } });
assert.equal((await store.get(U, "p-big")).data.files["big.txt"].length, big.length);
// Limits: told, not dropped.
await assert.rejects(store.put(U, { id: "p-huge", base: 0, data: { files: { "a": "x".repeat(5 * 1048576 + 10) } } }), (e) => e.status === 413 && /too big to sync/.test(e.message));
// Tombstones.
const del = await store.remove(U, "p-big");
c = await store.changes(U, w.v);
assert.deepEqual(c.items.map((i) => [i.id, Boolean(i.deleted)]), [["p-big", true]]);
assert.equal(del.v, c.v);
await assert.rejects(store.put(U, { id: "../x", base: 0, data: {} }), /Bad id/);
// Another user sees nothing of this one.
assert.deepEqual((await store.changes("user_two", 0)).items, []);

// ---------- the endpoint, two devices, one account ----------
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
process.env.CLERK_SECRET_KEY = "sk_test_x";
process.env.KV_REST_API_URL = "https://kv.test";
process.env.KV_REST_API_TOKEN = "t";
// Upstash isn't reachable in tests: the REST pipeline is served from the in-memory store.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith("https://kv.test/pipeline")) {
    delete process.env.KV_REST_API_URL;
    try { return new Response(JSON.stringify((await kv.redis(JSON.parse(init.body))).map((result) => ({ result })))); }
    finally { process.env.KV_REST_API_URL = "https://kv.test"; }
  }
  if (u.includes("jwks")) return new Response(JSON.stringify({ keys: [jwk] }));
  return realFetch(url, init);
};
const token = (sub) => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b({ alg: "RS256", kid: "k1", typ: "JWT" }), body = b({ sub, exp: Math.floor(Date.now() / 1000) + 300, azp: "https://fizz.test" });
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
};
const handler = (await import("../../netlify/functions/data.mjs")).default;
const call = (method, path, sub, body) => handler(new Request(`https://fizz.test/api/data${path}`, { method, headers: { authorization: `Bearer ${token(sub)}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
const web = "user_two", app = "user_two";
let res = await call("GET", "?since=0", web);
assert.equal(res.status, 200, await res.clone().text());
// The web writes a chat; the app, asking for changes, finds it and reads it.
res = await call("PUT", "", web, { id: "c-web1", name: "Launch plan", base: 0, data: { id: "web1", title: "Launch plan", updated: 1, messages: [{ id: "q", role: "user", content: "Plan a launch", at: 1 }] } });
assert.equal(res.status, 200);
const v1 = (await res.json()).v;
res = await call("GET", "?since=0", app);
const seen = await res.json();
assert.deepEqual(seen.items.map((i) => i.id), ["c-web1"]);
res = await call("GET", "?id=c-web1", app);
assert.equal((await res.json()).data.messages[0].content, "Plan a launch");
// The app answers in the same chat; the web sees the change on its next poll.
res = await call("PUT", "", app, { id: "c-web1", base: v1, data: { id: "web1", title: "Launch plan", updated: 2, messages: [{ id: "q", role: "user", content: "Plan a launch", at: 1 }, { id: "a", role: "assistant", content: "Day 1…", at: 2 }] } });
assert.equal(res.status, 200);
res = await call("GET", `?since=${v1}`, web);
const after = await res.json();
assert.deepEqual(after.items.map((i) => i.id), ["c-web1"]);
assert.equal((await (await call("GET", "?id=c-web1", web)).json()).data.messages.length, 2);
// Without a token: refused. A cookie-only call from another site: refused.
res = await handler(new Request("https://fizz.test/api/data?since=0"));
assert.equal(res.status, 401);
res = await handler(new Request("https://fizz.test/api/data", { method: "PUT", headers: { origin: "https://evil.test" }, body: "{}" }));
assert.equal(res.status, 403);
globalThis.fetch = realFetch;
console.log("Sync v2 tests passed");
