// Settings → Plan and the pricing page with a mocked account: current plan shown, usage, credits, cancel, history.
// Run: node tests/e2e/plan-settings.mjs   (SHOT=dir saves screenshots)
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
const day = 86400_000;
const prices = { pro: { amount: 20, currency: "USD", interval: "month" }, supreme: { amount: 60, currency: "USD", interval: "month" }, credits_10: { amount: 10, currency: "USD", credits: 1000 }, credits_25: { amount: 25, currency: "USD", credits: 2700 }, credits_50: { amount: 50, currency: "USD", credits: 5800 } };
const me = () => ({ enabled: true, provider: "paypal", plan: "pro", planName: "Pro", subscription: { status: "ACTIVE", provider: "paypal", until: Date.now() + 33 * day, renews: Date.now() + 30 * day, amount: 20 }, usage: { used: 137, limit: 500, resets: "00:00 UTC" }, credits: 1000, creditsPerMessage: 2, history: [{ at: Date.now() - day, kind: "subscription", name: "Fizz Pro", amount: 20, currency: "USD" }, { at: Date.now() - 2 * day, kind: "credits", name: "1,000 Fizz credits", amount: 10, currency: "USD" }], promotions: [], manageUrl: "https://www.sandbox.paypal.com/myaccount/autopay/", prices });

for (const vp of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
  const tag = `${vp.width}px`;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const errs = [];
  let state = me(), cancelled = 0;
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|clerk/, (r) => r.fulfill({ status: 200, body: "" }));
  await ctx.route("**/api/status", (r) => r.fulfill({ json: { server: true, plan: "pro", apps: [], ai: { configured: true, model: "m", dailyLimit: 50 }, connections: {}, google: {}, tools: {}, billing: { enabled: true, provider: "paypal" } } }));
  await ctx.route("**/api/billing?action=me", (r) => r.fulfill({ json: state }));
  await ctx.route("**/api/billing?action=prices", (r) => r.fulfill({ json: { enabled: true, provider: "paypal", prices } }));
  await ctx.route("**/api/billing?action=cancel", (r) => { cancelled++; state = { ...state, subscription: { ...state.subscription, status: "CANCELLED", renews: null }, history: [{ at: Date.now(), kind: "cancel", name: "Fizz Pro cancelled" }, ...state.history] }; return r.fulfill({ json: state }); });
  await ctx.route("**/api/business**", (r) => r.fulfill({ json: { results: [] } }));
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
  p.on("dialog", (d) => d.accept());
  await p.goto(B + "index.html");
  await p.evaluate(() => localStorage.setItem("fizz.rid.user", JSON.stringify({ id: "user_t", name: "Eddie", email: "t@example.com" })));

  // Pricing: Pro is the current plan, not "Upgrade to Pro".
  await p.goto(B + "pricing.html");
  await p.waitForFunction(() => document.querySelector('[data-plan-btn="pro"]')?.textContent.includes("current"), null, { timeout: 8000 }).catch(() => {});
  const proBtn = await p.locator('[data-plan-btn="pro"]').innerText();
  check(`${tag} pricing shows Pro as the current plan`, /current plan/i.test(proBtn), proBtn);
  check(`${tag} pricing: Free is included`, /Included/.test(await p.locator('[data-plan-btn="free"]').innerText()));
  check(`${tag} pricing: Supreme is an upgrade`, /Upgrade to Supreme/.test(await p.locator('[data-plan-btn="supreme"]').innerText()));
  if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/pricing-${tag}.png`, fullPage: false });

  // Manage → Settings → Plan inside Fizz.
  await p.locator('[data-plan-btn="pro"]').click();
  await p.waitForSelector("#fizz-settings[open] .pl-hero", { timeout: 10000 }).catch(() => {});
  const txt = await p.locator("#fizz-settings").innerText().catch(() => "");
  check(`${tag} "Manage" opens Settings → Plan`, /Fizz Pro/.test(txt) && /Renews on/.test(txt), txt.slice(0, 80));
  check(`${tag} shows today's usage`, /137 of 500 used/.test(txt));
  check(`${tag} shows credits and extra messages`, /1,000/.test(txt) && /about 500 more messages/.test(txt));
  check(`${tag} shows purchase history`, /1,000 Fizz credits/.test(txt) && /\$10/.test(txt));
  check(`${tag} Save button hidden on Plan`, await p.locator("#fizz-settings .dlg-actions").evaluate((e) => e.classList.contains("hidden")));
  if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/settings-plan-${tag}.png` });
  await p.locator("#fizz-settings [data-cancel-plan]").click();
  await p.waitForFunction(() => document.querySelector("#fizz-settings .pl-hero")?.innerText.includes("Cancelled"), null, { timeout: 8000 }).catch(() => {});
  const after = await p.locator("#fizz-settings .pl-hero").innerText();
  check(`${tag} cancel from Fizz`, cancelled === 1 && /Cancelled/.test(after) && /stays active until/.test(after), after.slice(0, 120));
  check(`${tag} no cancel button after cancelling`, (await p.locator("#fizz-settings [data-cancel-plan]").count()) === 0);
  if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/settings-cancelled-${tag}.png` });
  check(`${tag} no page errors`, !errs.length, errs.join(" | "));
  await ctx.close();
}
await browser.close();
server.close();
if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("Plan settings tests passed");
