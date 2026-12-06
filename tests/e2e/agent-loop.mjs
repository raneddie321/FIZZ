// Fizz DEV's loop in a real browser with a scripted model: it keeps going when a reply only announces the next step,
// shows a live task list while it works, waits and retries when the AI service is busy, says when Fizz AI switched
// models, and ends on <fizz-done>. Run: node tests/e2e/agent-loop.mjs
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";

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
const sse = (t) => t.match(/[\s\S]{1,40}/g).map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join("") + "data: [DONE]\n\n";
const F = (path, body) => `<fizz-file path="${path}">\n${body}\n</fizz-file>\n`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hi</title><link rel="stylesheet" href="style.css"></head><body><main><h1>Hello</h1></main></body></html>`;

async function open(viewport, script) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const errs = [], bodies = [];
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: "" }));
  await ctx.route("**/api/status", (r) => r.fulfill({ json: { server: true, plan: "pro", apps: [], ai: { configured: true, model: "test-model", dailyLimit: 50 }, connections: { github: { configured: true, connected: false } }, google: {}, tools: { search: "wikipedia" } } }));
  await ctx.route("**/api/ai/chat", async (r) => {
    bodies.push(r.request().postDataJSON());
    const next = script.shift() ?? "<fizz-done>Nothing left.</fizz-done>";
    if (next.wait) await new Promise((ok) => setTimeout(ok, next.wait));
    if (next.status) return r.fulfill({ status: next.status, headers: { "content-type": "application/json", ...(next.headers || {}) }, body: JSON.stringify({ error: { message: next.message || "busy" } }) });
    await r.fulfill({ status: 200, headers: { "content-type": "text/event-stream", ...(next.headers || {}) }, body: sse(typeof next === "string" ? next : next.text) });
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::|favicon/i.test(m.text())) errs.push(`console: ${m.text()}`); });
  await p.goto(B + "index.html");
  await p.evaluate(() => localStorage.setItem("fizz.rid.user", JSON.stringify({ id: "user_t", name: "Eddie", email: "t@example.com" })));
  await p.goto(B + "dev.html"); await p.waitForTimeout(900);
  return { ctx, p, errs, bodies };
}
const files = (p) => p.evaluate(() => Object.keys(FIZZ.loadData(FIZZ.auth.current()).projects[0].files));
const waitText = (p, t, timeout = 25000) => p.waitForFunction((x) => document.querySelector("#dev-app #thread")?.innerText.includes(x), t, { timeout }).then(() => true, () => false);

for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const tag = `${vp.width}px`;
  // 1. Announced but not done → continued automatically; live task list while it works; <fizz-done> ends it.
  {
    const script = [
      "<fizz-plan>\n- [x] Page (index.html)\n- [ ] Styles (style.css)\n</fizz-plan>\n" + F("index.html", PAGE) + "The page is in place. Now I'll add the styles in style.css.",
      { wait: 2500, text: "<fizz-plan>\n- [x] Page (index.html)\n- [x] Styles (style.css)\n</fizz-plan>\n" + F("style.css", "body { font-family: system-ui, sans-serif; margin: 0; padding: 24px; }\nh1 { font-size: 2rem; }") + "<fizz-done>A hello page with its styles, checked in the preview.</fizz-done>" },
    ];
    const { ctx, p, errs, bodies } = await open(vp, script);
    await p.fill("#dev-app #input", "build a hello landing page"); await p.keyboard.press("Enter");
    const panel = await p.waitForSelector("#dev-app .run-progress", { timeout: 15000 }).then(() => true, () => false);
    const panelText = panel ? await p.locator("#dev-app .run-progress").innerText() : "";
    check(`live task list while working (${tag})`, panel && /1 of 2 tasks done/.test(panelText) && /Step 2 of 40/.test(panelText), panelText.replace(/\n/g, " · "));
    check(`the task in progress is marked (${tag})`, panel && (await p.locator("#dev-app .run-progress li.now").innerText().catch(() => "")).includes("Styles"));
    if (process.env.SHOT && vp.width === 390) await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, "-working.png") });
    check(`"Thinking" names the step (${tag})`, await p.locator("#dev-app .thinking").innerText().then((t) => /Step 2/.test(t), () => false));
    const done = await waitText(p, "checked in the preview");
    check(`finished after the reminder (${tag})`, done && bodies.length === 2, `${bodies.length} AI calls`);
    check(`the reminder asked it to do the announced step (${tag})`, /said what you would do next but didn't do it/.test(JSON.stringify(bodies[1]?.messages?.at(-1) || "")));
    check(`the reminder shows as a quiet line (${tag})`, await p.locator("#dev-app .auto-notice").first().innerText().then((t) => /said what it would do next/.test(t), () => false));
    check(`both files written (${tag})`, (await files(p)).sort().join() === "index.html,style.css", (await files(p)).join());
    const html = await p.locator("#dev-app #thread").innerHTML();
    check(`no raw <fizz-done> tag shown (${tag})`, !html.includes("fizz-done"));
    await p.waitForFunction(() => !document.querySelector("#dev-app .run-progress"), null, { timeout: 25000 }).then(() => check(`progress panel goes away at the end (${tag})`, true), () => check(`progress panel goes away at the end (${tag})`, false));
    check(`build mode asks for a low temperature (${tag})`, bodies[0]?.temperature === 0.3, String(bodies[0]?.temperature));
    check(`system prompt has the hard rules (${tag})`, /EVERY REPLY — THE HARD RULES/.test(bodies[0]?.system || ""));
    check(`no script errors (${tag})`, !errs.length, errs.join(" | "));
    await ctx.close();
  }
  // 2. A busy AI service: the page waits and tries the same step again; a model switch shows one quiet line.
  {
    const script = [
      { status: 503, message: "The model is overloaded", headers: { "retry-after": "0" } },
      { status: 503, message: "The model is overloaded", headers: { "retry-after": "0" } },
      { text: F("index.html", PAGE) + "<fizz-done>Wrote the page.</fizz-done>", headers: { "x-fizz-switch": "moonshotai/kimi-k2|z-ai/glm-4.6|busy" } },
    ];
    const { ctx, p, errs, bodies } = await open(vp, script);
    await p.fill("#dev-app #input", "build a hello page"); await p.keyboard.press("Enter");
    const waiting = await waitText(p, "trying again in", 8000);
    check(`busy service: shows it's waiting to retry (${tag})`, waiting);
    const done = await waitText(p, "Wrote the page.");
    check(`busy service: the step ran again and finished (${tag})`, done && bodies.length === 3, `${bodies.length} AI calls`);
    check(`model switch is shown in one line (${tag})`, await p.locator("#dev-app .model-note").first().innerText().then((t) => t.includes("Switched to GLM 4.6 — Kimi K2 is busy"), () => false));
    check(`no error left on the reply (${tag})`, !(await p.locator("#dev-app .a-msg .notice").count()));
    check(`no script errors (busy) (${tag})`, !errs.length, errs.join(" | "));
    if (process.env.SHOT && vp.width === 390) await p.screenshot({ path: process.env.SHOT.replace(/\.png$/, "-switched.png") });
    await ctx.close();
  }
  // 3. A model that only talks: reminded 3 times, then it stops with a clear note and Keep going.
  {
    const talk = "Sure! I can build that landing page for you with a hero section.";
    const { ctx, p, errs, bodies } = await open(vp, [talk, talk, talk, talk]);
    await p.fill("#dev-app #input", "build a landing page for my bakery"); await p.keyboard.press("Enter");
    const stopped = await waitText(p, "Press Keep going");
    check(`a model that only talks is stopped after 3 reminders (${tag})`, stopped && bodies.length === 4, `${bodies.length} AI calls`);
    check(`Keep going is offered (${tag})`, await p.locator("#dev-app [data-continue]").count() > 0);
    check(`no script errors (talk) (${tag})`, !errs.length, errs.join(" | "));
    await ctx.close();
  }
}
await browser.close();
server.close();
console.log(failures ? `${failures} check(s) failed` : "Agent loop browser tests passed");
process.exit(failures ? 1 : 0);
