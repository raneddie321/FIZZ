// Two browsers signed in as the same RanEddie ID user, talking to the real sync v2 store (in memory): a chat and a
// project made on one show up on the other within a few seconds, a change on both is merged, a delete is followed.
// Run: node tests/e2e/sync-two-devices.mjs
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";

const store = await import("../../netlify/lib/data-store.mjs");
const ROOT = new URL("../../static-site/", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  try { const body = await readFile(join(ROOT, path === "/" ? "index.html" : path)); res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end("not found"); }
}).listen(0);
const B = `http://localhost:${server.address().port}/`;
const chrome = process.env.CHROME || (() => { const base = "/opt/pw-browsers"; for (const d of existsSync(base) ? readdirSync(base).sort().reverse() : []) for (const p of ["chrome-linux64/chrome", "chrome-linux/chrome"]) if (existsSync(join(base, d, p))) return join(base, d, p); })();
const browser = await chromium.launch({ executablePath: chrome });
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`); if (!ok) failures++; };
const UID = "user_same";
const sse = (t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\ndata: [DONE]\n\n`;

async function device(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|clerk/, (r) => r.fulfill({ status: 200, body: "" }));
  await ctx.route("**/api/status", (r) => r.fulfill({ json: { server: true, apps: [], ai: { configured: true }, connections: {}, google: {}, tools: { sync: true }, raneddieId: {} } }));
  await ctx.route("**/api/ai/chat", (r) => r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sse(`Answer from ${name}.`) }));
  // The real store behind the network: as the server would, for the signed-in user.
  await ctx.route("**/api/data**", async (r) => {
    const u = new URL(r.request().url()), m = r.request().method();
    try {
      const out = m === "GET" && u.searchParams.has("id") ? await store.get(UID, u.searchParams.get("id"))
        : m === "GET" ? await store.changes(UID, Number(u.searchParams.get("since")) || 0)
        : m === "PUT" ? await store.put(UID, r.request().postDataJSON())
        : await store.remove(UID, u.searchParams.get("id"));
      await r.fulfill({ json: out });
    } catch (e) { await r.fulfill({ status: e.status || 500, json: { error: { message: e.message } } }); }
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(B + "index.html");
  await p.evaluate((id) => localStorage.setItem("fizz.rid.user", JSON.stringify({ id, name: "Eddie", email: "eddie@example.test" })), UID);
  return { ctx, p, errs };
}
// Sign-in is RanEddie ID (Clerk) in real life; here the session token is stubbed and sync started by hand.
const startSync = (p) => p.evaluate(async () => { FIZZ.rid = { ...(FIZZ.rid || {}), token: async () => "test-token" }; await FIZZ.sync.start(); });
const waitFor = (p, fn, arg, ms = 15000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);

const web = await device("web");
const other = await device("other");
await web.p.goto(B + "chat.html"); await web.p.waitForTimeout(900);
await other.p.goto(B + "dev.html"); await other.p.waitForTimeout(900);
await startSync(web.p); await startSync(other.p);

// 1. A chat on one device…
await web.p.fill("#chat-app #input", "Plan a launch week"); await web.p.keyboard.press("Enter");
await waitFor(web.p, () => document.querySelector("#chat-app")?.innerText.includes("Answer from web."));
const t0 = Date.now();
const got = await waitFor(other.p, () => (FIZZ.loadData(FIZZ.auth.current()).conversations || []).some((c) => (c.messages || []).some((m) => m.content === "Plan a launch week")));
check("a chat made on one device shows up on the other", got, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
check("…with the answer too", await other.p.evaluate(() => FIZZ.loadData(FIZZ.auth.current()).conversations.some((c) => c.messages.some((m) => m.content === "Answer from web."))));

// 2. A project made on the other device shows up on the first.
await other.p.evaluate(() => { const u = FIZZ.auth.current(), d = FIZZ.loadData(u); d.projects.push({ id: "proj42", name: "Bakery site", color: "#1EBFF0", created: Date.now(), files: { "index.html": "<h1>Bread</h1>" }, chats: [], history: [], git: null, deploy: null }); FIZZ.saveData(u, d); });
check("a project made on one device shows up on the other", await waitFor(web.p, () => (FIZZ.loadData(FIZZ.auth.current()).projects || []).some((p) => p.id === "proj42" && p.files["index.html"] === "<h1>Bread</h1>")));

// 3. Both change the same project at once: nothing is lost.
await web.p.evaluate(() => { const u = FIZZ.auth.current(), d = FIZZ.loadData(u), p = d.projects.find((x) => x.id === "proj42"); p.files["about.html"] = "about (web)"; p.files["index.html"] = "<h1>Bread (web)</h1>"; FIZZ.saveData(u, d); });
await other.p.evaluate(() => { const u = FIZZ.auth.current(), d = FIZZ.loadData(u), p = d.projects.find((x) => x.id === "proj42"); p.files["menu.html"] = "menu (other)"; p.files["index.html"] = "<h1>Bread (other)</h1>"; FIZZ.saveData(u, d); });
const both = (p) => waitFor(p, () => { const p = (FIZZ.loadData(FIZZ.auth.current()).projects || []).find((x) => x.id === "proj42"); return p && p.files["about.html"] && p.files["menu.html"] && Object.keys(p.files).some((k) => k.includes("(other device)")); }, null, 20000);
check("changed on both: both new files kept, and both versions of the same file", (await both(web.p)) && (await both(other.p)));
const files = await web.p.evaluate(() => Object.keys(FIZZ.loadData(FIZZ.auth.current()).projects.find((x) => x.id === "proj42").files).sort());
check("…the project's files on the first device", files.length === 4, files.join(", "));

// 4. Deleting a chat on one device deletes it on the other.
const chatId = await web.p.evaluate(() => FIZZ.loadData(FIZZ.auth.current()).conversations.find((c) => c.messages.some((m) => m.content === "Plan a launch week")).id);
await other.p.evaluate((id) => { const u = FIZZ.auth.current(), d = FIZZ.loadData(u); d.conversations = d.conversations.filter((c) => c.id !== id); FIZZ.saveData(u, d); }, chatId);
check("a chat deleted on one device is deleted on the other", await waitFor(web.p, (id) => !(FIZZ.loadData(FIZZ.auth.current()).conversations || []).some((c) => c.id === id), chatId, 20000));

// 5. Settings follow: no keys.
await web.p.evaluate(() => { const u = FIZZ.auth.current(), d = FIZZ.loadData(u); d.settings.style = "concise"; d.settings.openrouterKey = "sk-or-secret"; FIZZ.saveData(u, d); });
check("a setting follows the user", await waitFor(other.p, () => FIZZ.loadData(FIZZ.auth.current()).settings.style === "concise"));
const leaked = JSON.stringify(await store.get(UID, "settings")).includes("sk-or-secret");
check("keys are never synced", !leaked);
check("no script errors", !web.errs.length && !other.errs.length, [...web.errs, ...other.errs].join(" | "));

await browser.close();
server.close();
console.log(failures ? `${failures} check(s) failed` : "Two-device sync tests passed");
process.exit(failures ? 1 : 0);
