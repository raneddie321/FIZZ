// Replays 15 Fizz DEV tasks through the real cloud runner and the real Fizz AI proxy, with a scripted "mid-tier
// model" behind the proxy, and compares two versions of the loop. The model's behaviour is scripted from failures
// seen in real runs (announces a step and stops, leaves tasks open, 429 / 503, a daily free-tier limit, a stream that
// breaks off, a reply cut off at the length limit) — so this measures the loop, not a model's coding skill.
//
//   node scripts/agent-eval.mjs                 → the current files ("after") against git ref BASE ("before")
//   BASE=5381c13 node scripts/agent-eval.mjs
//
// A task counts as finished when the run ended on its own (no "continue" typed by the user) with every expected file
// written. A silent stop is a run that ended unfinished without an error or a note saying why.
import { createServer } from "node:http";
import { mkdtemp, writeFile, readFile, mkdir, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, execFileSync } from "node:child_process";

const ROOT = new URL("../", import.meta.url).pathname;
const BASE = process.env.BASE || "5381c13";
const LIB = ["netlify/lib/agent-core.mjs", "netlify/lib/ai-chat-core.mjs", "netlify/lib/runner/agent-runner.mjs"];

async function version(name, ref) {
  const dir = await mkdtemp(join(tmpdir(), `fizz-eval-${name}-`));
  for (const f of LIB) {
    const text = ref ? execFileSync("git", ["show", `${ref}:${f}`], { cwd: ROOT, encoding: "utf8" }) : await readFile(join(ROOT, f), "utf8");
    await writeFile(join(dir, f.split("/").pop()), text);
  }
  return { name, dir, chat: (await import(join(dir, "ai-chat-core.mjs"))).handleChat };
}

const F = (path, body = `content of ${path}`) => `<fizz-file path="${path}">\n${body}\n</fizz-file>\n`;
const plan = (items, done) => `<fizz-plan>\n${items.map((t, i) => `- [${i < done ? "x" : " "}] ${t}`).join("\n")}\n</fizz-plan>\n`;
const busy = (status = 503, extra = {}) => ({ status, body: { error: { message: "The model is overloaded. Please try again." } }, ...extra });
const quota = { status: 429, sticky: true, body: { error: { message: "Rate limit exceeded: free-models-per-day. Add credits to unlock more requests." } } };

// Each task: the files that must exist at the end, and what the model does on each call, in order.
const TASKS = [
  { name: "Landing page", files: ["index.html", "css/style.css"], script: [plan(["Page", "Styles"], 2) + F("index.html") + F("css/style.css") + "<fizz-done>Landing page with styles.</fizz-done>"] },
  { name: "Snake game", files: ["index.html", "js/game.js"], script: [plan(["Page", "Game loop"], 1) + F("index.html") + "The page is ready. Now I'll write the game loop in js/game.js.", plan(["Page", "Game loop"], 2) + F("js/game.js") + "<fizz-done>Snake game.</fizz-done>"] },
  { name: "Fix a bug (existing repo)", files: ["src/app.js"], seed: { "src/app.js": "let total = 0\n" }, script: ['<fizz-grep pattern="total"/>', F("src/app.js", "let total = 1") + "<fizz-done>Fixed the starting total.</fizz-done>"] },
  { name: "Add a feature (existing repo)", files: ["src/search.js", "src/filters.js", "src/ui.js"], seed: { "src/app.js": "export {}\n" }, script: [plan(["Search", "Filters", "UI"], 1) + F("src/search.js") + "Search is in place.", plan(["Search", "Filters", "UI"], 2) + F("src/filters.js"), plan(["Search", "Filters", "UI"], 3) + F("src/ui.js") + "<fizz-done>Search with filters.</fizz-done>"] },
  { name: "Document (report page)", files: ["report.html"], script: [busy(503), plan(["Report"], 1) + F("report.html") + "<fizz-done>The report.</fizz-done>"] },
  { name: "Multi-file app (modules)", files: ["index.html", "js/main.js", "js/store.js"], script: [{ text: plan(["Shell", "Store", "Main"], 1) + F("index.html") + `<fizz-file path="js/store.js">\nexport const`, cut: true }, F("js/store.js") + F("js/main.js") + plan(["Shell", "Store", "Main"], 3) + "<fizz-done>Todo app.</fizz-done>"] },
  { name: "Portfolio (talks first)", files: ["index.html"], script: ["Sure! I can build that portfolio for you with a hero, projects and contact section.", F("index.html") + "<fizz-done>Portfolio.</fizz-done>"] },
  { name: "Dashboard (stream breaks)", files: ["index.html", "js/chart.js"], script: [{ streamError: "Provider disconnected" }, F("index.html") + F("js/chart.js") + "<fizz-done>Dashboard.</fizz-done>"] },
  { name: "Quiz app (daily limit)", files: ["index.html", "js/quiz.js"], script: [quota, F("index.html") + F("js/quiz.js") + "<fizz-done>Quiz.</fizz-done>"] },
  { name: "Blog (announces in Hebrew)", files: ["index.html", "js/posts.js"], script: [F("index.html") + "הדף מוכן. עכשיו אצור את js/posts.js.", F("js/posts.js") + "<fizz-done>הבלוג מוכן.</fizz-done>"] },
  { name: "Calculator", files: ["index.html", "js/calc.js"], script: [F("index.html") + F("js/calc.js") + "<fizz-done>Calculator.</fizz-done>"] },
  { name: "Weather widget (search first)", files: ["index.html"], script: ["<fizz-search>open-meteo api docs</fizz-search>", F("index.html") + "<fizz-done>Weather widget on Open-Meteo.</fizz-done>"] },
  { name: "Kanban board (tasks left open)", files: ["index.html", "js/board.js", "js/drag.js"], script: [plan(["Shell", "Board", "Drag"], 1) + F("index.html") + "Here is the shell of the board.", plan(["Shell", "Board", "Drag"], 2) + F("js/board.js") + "The board renders columns.", plan(["Shell", "Board", "Drag"], 3) + F("js/drag.js") + "<fizz-done>Kanban board.</fizz-done>"] },
  { name: "Invoice page (429 ×3)", files: ["invoice.html"], script: [busy(429, { headers: { "retry-after": "1" } }), busy(429, { headers: { "retry-after": "1" } }), busy(429, { headers: { "retry-after": "1" } }), F("invoice.html") + "<fizz-done>Invoice.</fizz-done>"] },
  { name: "Chat UI (ends on a colon)", files: ["index.html", "js/chat.js"], script: [F("index.html") + "Here is the chat script:", F("js/chat.js") + "<fizz-done>Chat UI.</fizz-done>"] },
];

const sse = (text, { cut = false, error = "" } = {}) => {
  const parts = (text.match(/[\s\S]{1,30}/g) || []).map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`);
  if (error) return parts.slice(0, 1).join("") + `data: ${JSON.stringify({ error: { message: error } })}\n\n`;
  return parts.join("") + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: cut ? "length" : "stop" }] })}\n\ndata: [DONE]\n\n`;
};

async function runTask(v, task) {
  const queue = task.script.slice();
  const sticky = {}; // model → an error it keeps returning (a daily limit)
  let calls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://openrouter.ai/")) return realFetch(url, init);
    const model = JSON.parse(init.body).model;
    calls++;
    if (sticky[model]) return new Response(JSON.stringify(sticky[model].body), { status: sticky[model].status });
    const next = queue.shift() ?? "<fizz-done>Nothing left.</fizz-done>";
    if (typeof next === "object" && next.status) {
      if (next.sticky) sticky[model] = next;
      return new Response(JSON.stringify(next.body), { status: next.status, headers: next.headers || {} });
    }
    if (typeof next === "object" && next.streamError) return new Response(sse("Partial reply", { error: next.streamError }), { headers: { "content-type": "text/event-stream" } });
    return new Response(sse(typeof next === "string" ? next : next.text, { cut: next.cut }), { headers: { "content-type": "text/event-stream" } });
  };
  const env = (k) => ({ OPENROUTER_KEY: "test-key", FIZZ_DEFAULT_MODEL: "primary/model", FIZZ_FALLBACK_MODELS: "backup/model" })[k];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (req.url.startsWith("/api/web/search")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ results: [{ title: "Docs", url: "https://example.com", snippet: "docs" }] })); }
    const r = await v.chat(new Request(`http://eval${req.url}`, { method: "POST", body, headers: { "content-type": "application/json" } }), { env, ip: "1", bump: async () => true, run: { kind: "run", u: "eval", ai: null } });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    if (r.body) for await (const c of r.body) res.write(c);
    res.end();
  }).listen(0);
  const root = await mkdtemp(join(tmpdir(), "fizz-eval-run-"));
  const app = join(root, "app"), dir = join(root, "run");
  await mkdir(app, { recursive: true }); await mkdir(dir, { recursive: true });
  for (const [p, t] of Object.entries(task.seed || {})) { await mkdir(join(app, p, ".."), { recursive: true }); await writeFile(join(app, p), t); }
  await cp(join(v.dir, "agent-core.mjs"), join(root, "agent-core.mjs"));
  await cp(join(v.dir, "agent-runner.mjs"), join(root, "agent-runner.mjs"));
  await writeFile(join(dir, "input.json"), JSON.stringify({ origin: `http://127.0.0.1:${server.address().port}`, token: "T", system: "sys", messages: [{ role: "user", content: `build: ${task.name}` }], mode: "build", step: 1, maxSteps: 40, temperature: 0.3, perm: { mode: "auto" }, files: task.seed || {}, appDir: app }));
  const t0 = Date.now();
  await new Promise((ok) => spawn(process.execPath, [join(root, "agent-runner.mjs"), dir], { stdio: "ignore" }).on("close", ok));
  const ms = Date.now() - t0;
  server.close();
  globalThis.fetch = realFetch;
  const state = JSON.parse(await readFile(join(dir, "state.json"), "utf8"));
  const have = await Promise.all(task.files.map((f) => readFile(join(app, f), "utf8").then((t) => t.startsWith("content of") || t.length > 0, () => false)));
  const finished = ["done", "handoff"].includes(state.status) && have.every(Boolean);
  const replies = state.steps.filter((s) => s.reply).length;
  const told = state.status === "error" || state.status === "paused" || (state.turn?.nudges >= 3);
  return { finished, silent: !finished && !told, status: state.status, steps: replies, calls, ms, error: state.error || "" };
}

const before = await version("before", BASE);
const after = await version("after", null);
const rows = [];
for (const task of TASKS) {
  const b = await runTask(before, task);
  const a = await runTask(after, task);
  rows.push({ task: task.name, b, a });
  console.error(`${task.name}: before ${b.finished ? "finished" : b.status} · after ${a.finished ? "finished" : a.status}`);
}
const cell = (r) => `${r.finished ? "✅ finished" : r.silent ? "❌ stopped silently" : `❌ ${r.status}`} · ${r.steps} step${r.steps === 1 ? "" : "s"} · ${(r.ms / 1000).toFixed(1)}s${!r.finished && r.error ? ` · “${r.error.slice(0, 60)}”` : ""}`;
const sum = (k) => ({ fin: rows.filter((r) => r[k].finished).length, silent: rows.filter((r) => r[k].silent).length });
const B = sum("b"), A = sum("a");
console.log(`| # | Task (scripted behaviour) | Before (${BASE}) | After |\n|---|---|---|---|`);
rows.forEach((r, i) => console.log(`| ${i + 1} | ${r.task} | ${cell(r.b)} | ${cell(r.a)} |`));
console.log(`| | **Finished without typing "continue"** | **${B.fin}/15 (${Math.round((B.fin / 15) * 100)}%)** | **${A.fin}/15 (${Math.round((A.fin / 15) * 100)}%)** |`);
console.log(`| | **Silent stops** | **${B.silent}** | **${A.silent}** |`);
