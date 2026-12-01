// Fizz DEV's cloud runner: Fizz Code's loop, running in the user's cloud sandbox so a task keeps going after the
// page is closed or the phone locks. Started by api/sandbox (action "agent-start") as `node agent-runner.mjs <dir>`.
//
// It does what it can on its own — writes files, runs commands, searches the web, reads pages, looks through the
// project — and writes its progress to <dir>/state.json, which the page reads back. Anything it can't do here (a
// connected app, the cloud browser, pushing, a question for the user) or that needs the user's OK stops the run as a
// "handoff": the page picks up from exactly that point when it's open again, with its own permission gate.
//
// It never holds the user's keys: model calls and web searches go through Fizz with a short-lived run token that only
// allows those two things.
import { readFile, writeFile, rename, mkdir, access } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import * as C from "./agent-core.mjs";

const DIR = process.argv[2];
const input = JSON.parse(await readFile(join(DIR, "input.json"), "utf8"));
const APP = input.appDir;
const SUPPORTED = new Set(["run", "sandbox", "search", "fetch", "tree", "grep", "read", "symbols"]);
const FEEDBACK = SUPPORTED; // every tool the runner runs sends its result back
const SECRET = /(^|\/)\.env(\.(?!example$|sample$|template$)[^/]*)?$/;
const files = { ...input.files };
const resumedState = input.resume ? JSON.parse(await readFile(join(DIR, "state.json"), "utf8").catch(() => "null") || "null") : null;
const checkpoint = input.resume ? JSON.parse(await readFile(join(DIR, "checkpoint.json"), "utf8").catch(() => "null") || "null") : null;
const state = resumedState || { status: "running", steps: [], error: "", startedAt: Date.now(), updatedAt: Date.now() };
state.status = "running"; state.error = "";
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

let saving = null, again = false, checkpointData = null;
async function save() {
  state.updatedAt = Date.now();
  if (saving) { again = true; return saving; }
  saving = (async () => {
    do {
      again = false;
      const tmp = join(DIR, `state.${process.pid}.tmp`);
      await writeFile(tmp, JSON.stringify(state));
      await rename(tmp, join(DIR, "state.json"));
      if (checkpointData) {
        const checkpointTmp = join(DIR, `checkpoint.${process.pid}.tmp`);
        await writeFile(checkpointTmp, JSON.stringify(checkpointData()));
        await rename(checkpointTmp, join(DIR, "checkpoint.json"));
      }
    } while (again);
  })().finally(() => { saving = null; });
  return saving;
}
// Keep the poller's liveness timestamp fresh during long commands and slow model responses.
const heartbeat = setInterval(() => { if (state.status === "running") save().catch(() => {}); }, 30_000);
heartbeat.unref?.();
const stopped = async () => { try { await access(join(DIR, "stop")); return true; } catch { return false; } };

// ---------- the model, through Fizz ----------
async function callModel(messages, onText) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("The AI response timed out after 8 minutes.")), 8 * 60_000);
  let res;
  try {
    res = await fetch(`${input.origin}/api/ai/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-fizz-run": input.token },
      body: JSON.stringify({ system: input.system, messages: messages.map(({ role, content }) => ({ role, content })), model: input.model || undefined, temperature: input.temperature ?? undefined }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    throw Object.assign(new Error(error?.name === "AbortError" ? "The AI response timed out after 8 minutes." : (error?.message || "Could not reach the AI service.")), { status: 408 });
  }
  if (!res.ok) {
    clearTimeout(timeout);
    let msg = `The AI service returned an error (${res.status}).`, code = "";
    try { const j = (await res.json()).error || {}; msg = j.message || msg; code = j.code || ""; } catch {}
    throw Object.assign(new Error(msg), { status: res.status, code, retryAfter: res.headers.get("retry-after") });
  }
  const switched = (res.headers.get("x-fizz-switch") || "").split("|");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", text = "", stop = null;
  try {
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      // An error in the middle of the stream: the provider dropped the reply, so it is worth another try.
      if (j.error) throw Object.assign(new Error(j.error.message || "The AI service failed."), { status: Number(j.error.code) || 502 });
      // OpenAI-compatible and Anthropic streams.
      const piece = j.choices?.[0]?.delta?.content ?? (j.type === "content_block_delta" ? j.delta?.text : "") ?? "";
      const fin = j.choices?.[0]?.finish_reason || (j.type === "message_delta" ? j.delta?.stop_reason : null);
      if (fin) stop = fin === "length" || fin === "max_tokens" ? "max_tokens" : fin;
      if (piece) { text += piece; onText(text); }
    }
  }
  } catch (error) {
    if (controller.signal.aborted) throw Object.assign(new Error("The AI response timed out after 8 minutes."), { status: 408 });
    throw error;
  } finally {
    clearTimeout(timeout);
    try { reader.releaseLock(); } catch {}
  }
  return { text, stop, switched: switched.length === 3 ? C.switchNote(...switched) : "" };
}

/**
 * callModel, but a busy, dropped or timed-out call doesn't end the run: it is tried again after 1s, 3s, 9s, 30s and
 * 60s (or what Retry-After asks). Fizz's AI endpoint itself moves to a fallback model when the owner set some up.
 * A reply too long for the model's context is shortened once and sent again. `onWait(ms, error)` shows the wait.
 */
async function callModelRetrying(messages, onText, onWait) {
  let shrunk = false;
  for (let attempt = 0; ; attempt++) {
    try {
      return await callModel(messages, onText);
    } catch (e) {
      if (C.isContextOverflow(e) && !shrunk) {
        shrunk = true;
        const r = C.shrinkMessages(messages);
        if (r.changed) { messages.splice(0, messages.length, ...r.messages); continue; }
      }
      if (e.code === "quota") throw e; // the user's daily Fizz AI messages are used up: waiting won't help today
      const next = C.providerRetry({ status: e.status || 0, message: e.message, retryAfter: e.retryAfter, attempt, maxRetries: 5, maxWaitMs: 120_000, backoff: [1000, 3000, 9000, 30_000, 60_000] });
      if (next.action !== "retry") throw e;
      await onWait(next.waitMs, e);
      // Wait in short slices so Stop still works during a long back-off.
      for (let left = next.waitMs; left > 0; left -= 1000) {
        if (await stopped()) throw e;
        await new Promise((ok) => setTimeout(ok, Math.min(1000, left)));
      }
    }
  }
}

/** Keeps the conversation inside the model's context: long older messages are shortened before it overflows. */
function fitContext(messages) {
  const budget = Math.round(C.contextSize(input.model || "", input.contextWindow) * 0.7) - C.estimateTokens(input.system);
  for (let i = 0; i < 3 && C.messagesTokens(messages) > budget; i++) {
    const r = C.shrinkMessages(messages);
    if (!r.changed) break;
    messages.splice(0, messages.length, ...r.messages);
  }
}

// ---------- tools ----------
const first = (s) => String(s || "").split("\n")[0].trim().slice(0, 500);
const clean = (p) => String(p || "").trim().replace(/^\.?\/+/, "").replace(/\/+$/, "");
const DESCRIBE = {
  run: (t) => ({ kind: "run", target: first(t.body) }),
  sandbox: (t) => ({ kind: "run", target: first(t.body) }),
  search: (t) => ({ kind: "network", target: `search ${first(t.body)}`, readOnly: true }),
  fetch: (t) => ({ kind: "network", target: `fetch ${t.attrs.url || first(t.body)}`, readOnly: true }),
  tree: (t) => ({ kind: "read", target: `tree ${clean(t.attrs.path)}`, readOnly: true }),
  grep: (t) => ({ kind: "read", target: `grep ${String(t.attrs.pattern || t.body).slice(0, 120)}`, readOnly: true }),
  read: (t) => ({ kind: "read", target: `read ${clean(t.attrs.path)}`, readOnly: true }),
  symbols: (t) => ({ kind: "read", target: `symbols ${clean(t.attrs.path)}`, readOnly: true }),
};
function allowed(t) {
  const d = DESCRIBE[t.type]?.(t);
  if (!d) return false;
  const r = C.decidePermission({ mode: input.perm.mode, rules: input.perm.rules, project: input.perm.project, projectTrusted: input.perm.projectTrusted, kind: d.kind, target: d.target, readOnly: d.readOnly, planApproved: true });
  return r.decision === "allow";
}

async function web(path) {
  const res = await fetch(`${input.origin}${path}`, { headers: { "x-fizz-run": input.token } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error?.message || `Fizz returned ${res.status}.`);
  return j;
}

function sh(cmd, { timeoutMs = 6 * 60 * 60_000, background = false } = {}) {
  return new Promise((resolve) => {
    const script = `cd ${APP} && touch /tmp/fizz-run-start && (${cmd}) 2>&1; code=$?; find . -newer /tmp/fizz-run-start -type f -not -path './node_modules/*' -not -path './.git/*' -not -path '*/__pycache__/*' -size -400k 2>/dev/null | head -100 > /tmp/fizz-run-changed; exit $code`;
    const child = spawn("bash", ["-lc", script], { detached: true, stdio: background ? "ignore" : ["ignore", "pipe", "pipe"] });
    if (background) { child.unref(); return resolve({ code: 0, out: `Started in the background.${input.sandboxUrl ? ` If it serves on port 3000, it's at ${input.sandboxUrl}` : ""}` }); }
    let out = "", pauseSent = false;
    const add = (b) => { out += b.toString(); if (out.length > 200_000) out = out.slice(-100_000); };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const stopWatcher = setInterval(async () => {
      if (pauseSent || !(await stopped())) return;
      pauseSent = true;
      try { process.kill(-child.pid, "SIGTERM"); } catch { try { child.kill("SIGTERM"); } catch {} }
    }, 1000);
    stopWatcher.unref?.();
    const timer = setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} child.kill("SIGKILL"); out += `\n[Stopped after ${Math.round(timeoutMs / 60000)} minutes.]`; }, timeoutMs);
    child.on("close", (code) => { clearTimeout(timer); clearInterval(stopWatcher); resolve({ code: code ?? 124, out: out.slice(-20_000) }); });
  });
}
/** A short read-only command in the project folder (git grep, ls-files): → its output. */
function capture(cmd, timeoutMs = 60_000) {
  return new Promise((resolve) => {
    const child = spawn("bash", ["-c", `cd ${APP} && ${cmd}`], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (b) => { if (out.length < 2_000_000) out += b.toString(); });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out }); });
  });
}
const sq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
// A repository that lives in the sandbox (input.remote): the page holds only the files it has looked at, the rest is
// read from disk here; what this run reads is sent back (reply.pulled) so the page's copy matches before edits apply.
const pulled = {};
async function fromDisk(path) {
  if (typeof files[path] === "string") return files[path];
  if (!input.remote || !C.validPath(path)) return undefined;
  const b = await readFile(join(APP, path)).catch(() => null);
  if (!b || b.length > 2_000_000) return undefined;
  const text = b.toString("utf8");
  if (/[\u0000]/.test(text.slice(0, 8000))) return undefined;
  files[path] = text;
  pulled[path] = text;
  return text;
}
/** Files read from disk since the last call ride on this reply (the page fills them in before applying it). */
function attachPulled(reply) {
  const got = Object.keys(pulled);
  if (!got.length) return false;
  reply.pulled = { ...(reply.pulled || {}), ...pulled };
  for (const k of got) delete pulled[k];
  return true;
}
async function changedFiles() {
  const list = (await readFile("/tmp/fizz-run-changed", "utf8").catch(() => "")).split("\n").map((l) => l.replace(/^\.\//, "").trim()).filter(Boolean).slice(0, 100);
  const out = {};
  for (const p of list) {
    const b = await readFile(join(APP, p)).catch(() => null);
    if (!b) continue;
    const text = b.toString("utf8");
    if (/[\u0000-\u0008\u000E-\u001F]/.test(text.slice(0, 2000))) out[p] = { base64: b.toString("base64") };
    else { out[p] = text; files[p] = text; }
  }
  return out;
}
async function find(raw) {
  const path = clean(raw);
  if (typeof (await fromDisk(path)) === "string") return { path };
  const name = path.split("/").pop().toLowerCase(), stem = name.replace(/\.[^.]+$/, "");
  let near = Object.keys(files).filter((f) => { const b = f.toLowerCase().split("/").pop(); return b === name || b.replace(/\.[^.]+$/, "") === stem; }).slice(0, 5);
  if (input.remote && name) near = (await capture(`git ls-files | grep -i -F -e ${sq(name)} | head -n 5`)).out.split("\n").filter(Boolean);
  if (near.length === 1 && near[0].toLowerCase().endsWith(path.toLowerCase()) && typeof (await fromDisk(near[0])) === "string") return { path: near[0] };
  return { miss: `There is no file ${path || "(no path given)"}.${near.length ? ` Did you mean: ${near.join(", ")}?` : " Use <fizz-tree/> to see what exists."}` };
}
const mask = (text) => String(text).split("\n").map((l) => (/^\s*(export\s+)?[A-Za-z_][\w.]*\s*=/.test(l) ? l.replace(/=.*$/, "=•••• (set — the value is hidden from you)") : l)).join("\n");

async function runTool(t) {
  switch (t.type) {
    case "run":
    case "sandbox": {
      const cmd = t.body.trim();
      if (!cmd) return { ok: false, text: "The command was empty." };
      const bg = t.attrs.background === "true";
      const r = await sh(cmd, { background: bg });
      const changed = bg ? {} : await changedFiles();
      const names = Object.keys(changed);
      return { ok: r.code === 0, text: `$ ${first(cmd)}\n${r.out || "(no output)"}\n[exit code ${r.code}]${names.length ? `\nChanged files: ${names.join(", ")}` : ""}`, files: changed, cloud: true };
    }
    case "search": {
      const q = (t.body || t.attrs.q || "").trim();
      if (!q) return { ok: false, text: "The search was empty." };
      const r = await web(`/api/web/search?${new URLSearchParams({ q, count: "8" })}`);
      if (!r.results?.length) return { ok: true, text: `No results for “${q}”.` };
      return { ok: true, text: `Results for “${q}” (${r.provider}):\n` + r.results.map((x, i) => `${i + 1}. ${x.title} — ${x.url}${x.snippet ? `\n   ${x.snippet}` : ""}`).join("\n") };
    }
    case "fetch": {
      const url = (t.attrs.url || t.body || "").trim();
      if (!/^https?:\/\//i.test(url)) return { ok: false, text: "Give a full link that starts with https://." };
      const r = await web(`/api/web/read?${new URLSearchParams({ url })}`);
      return { ok: !(r.status >= 400), text: `${r.title ? `# ${r.title}\n` : ""}${r.url}${r.status && r.status >= 400 ? ` (HTTP ${r.status})` : ""}\n\n${r.text}${r.truncated ? "\n\n[The page was longer; this is the start.]" : ""}` };
    }
    case "tree": {
      const depth = Math.min(8, Math.max(1, Number(t.attrs.depth) || 3));
      if (input.remote) {
        const base = clean(t.attrs.path);
        const r = await capture(`find ${base ? sq(base) : "."} -type f -not -path '*/.git/*' -not -path '*/node_modules/*' -printf '%s\\t%P\\n' 2>/dev/null | head -n 200000`);
        const list = r.out.split("\n").filter(Boolean).map((l) => { const i = l.indexOf("\t"); return { size: Number(l.slice(0, i)) || 0, path: (base ? `${base}/` : "") + l.slice(i + 1) }; });
        return { ok: true, text: C.treeText(list, { path: base, depth, max: 400 }) };
      }
      return { ok: true, text: C.treeText(Object.entries(files).map(([path, v]) => ({ path, size: typeof v === "string" ? v.length : 0 })), { path: clean(t.attrs.path), depth, max: 400 }) };
    }
    case "grep": {
      const pattern = String(t.attrs.pattern || t.body || "");
      if (!pattern.trim()) return { ok: false, text: 'Give a pattern to search for: <fizz-grep pattern="…"/>.' };
      const max = Math.min(200, Math.max(1, Number(t.attrs.max) || 80));
      if (input.remote) {
        const base = clean(t.attrs.path), glob = String(t.attrs.glob || "");
        const spec = glob ? `:(glob)${base ? `${base}/` : ""}${glob.includes("/") ? glob : `**/${glob}`}` : base || ".";
        const g = await capture(`git grep -n -I --no-color ${t.attrs["ignore-case"] === "true" ? "-i " : ""}-E -e ${sq(pattern)} -- ${sq(spec)} | head -n ${max + 1}`);
        const lines = g.out.split("\n").filter((l) => l && !SECRET.test(l.split(":")[0]));
        if (!lines.length) return { ok: true, text: `No matches for ${pattern}${base ? ` under ${base}` : ""}.` };
        return { ok: true, text: `${Math.min(lines.length, max)}${lines.length > max ? "+" : ""} match${lines.length === 1 ? "" : "es"}${lines.length > max ? " (more exist: narrow the pattern, path or glob)" : ""}:\n${lines.slice(0, max).map((l) => l.slice(0, 300)).join("\n")}` };
      }
      const r = C.grepFiles(files, { pattern, path: clean(t.attrs.path), glob: t.attrs.glob || "", ignoreCase: t.attrs["ignore-case"] === "true", max, skip: (p, text) => typeof text !== "string" || SECRET.test(p) || text.length > 1_500_000 });
      if (!r.matches.length) return { ok: true, text: `No matches for ${pattern}.` };
      return { ok: true, text: `${r.matches.length}${r.truncated ? "+" : ""} match${r.matches.length === 1 ? "" : "es"} in ${r.files} file${r.files === 1 ? "" : "s"}:\n${r.matches.map((m) => `${m.path}:${m.line}: ${m.text}`).join("\n")}` };
    }
    case "read": {
      const f = await find(t.attrs.path || t.body);
      if (f.miss) return { ok: false, text: f.miss };
      const r = C.readLines(SECRET.test(f.path) ? mask(files[f.path]) : files[f.path], t.attrs.lines || "");
      return { ok: true, text: `${f.path} — lines ${r.from}–${r.to} of ${r.total}:\n${r.text}${r.more ? `\n… ${r.total - r.to} more lines: ask for lines="${r.to + 1}-${Math.min(r.total, r.to + 400)}".` : ""}` };
    }
    case "symbols": {
      const f = await find(t.attrs.path || t.body);
      if (f.miss) return { ok: false, text: f.miss };
      if (SECRET.test(f.path)) return { ok: true, text: `${f.path} has no outline (secret).` };
      const list = C.symbolsOf(files[f.path], f.path);
      return { ok: true, text: list.length ? `${f.path} — ${list.length} symbols:\n${list.map((x) => `${String(x.line).padStart(5)}  ${x.text}`).join("\n")}` : `${f.path} has no symbols I can outline.` };
    }
  }
  return { ok: false, text: "Not available in the cloud." };
}

// ---------- files the reply writes ----------
async function writeProjectFile(path, content) {
  files[path] = content;
  const full = join(APP, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
}
async function applyReply(reply, parsed) {
  const errors = {};
  if (reply.mode !== "build" && reply.mode !== "do") return errors;
  const proposals = [];
  for (const f of parsed.files) if (f.closed && C.validPath(f.path)) proposals.push({ path: f.path, after: f.content });
  for (const e of parsed.edits) {
    if (!e.closed || !C.validPath(e.path)) continue;
    const current = proposals.findLast((x) => x.path === e.path)?.after ?? (await fromDisk(e.path));
    if (typeof current !== "string") { errors[e.path] = `${e.path} doesn't exist yet (or isn't a text file): write it whole with <fizz-file>.`; continue; }
    const r = C.applyHunks(current, e.hunks);
    if (r.error) errors[e.path] = r.error;
    else proposals.push({ path: e.path, after: r.text });
  }
  for (const x of proposals) {
    const perm = C.decidePermission({ mode: input.perm.mode, rules: input.perm.rules, project: input.perm.project, projectTrusted: input.perm.projectTrusted, kind: "edit", target: x.path, planApproved: true });
    if (perm.decision === "deny") { errors[x.path] = `Blocked: ${perm.message || "a rule doesn't allow editing this file."}`; continue; }
    await writeProjectFile(x.path, x.after);
  }
  return errors;
}

// ---------- Fizz chat: one answer, with up to 3 rounds of web searches and page reads ----------
async function chatRun() {
  const TAG = /<(search|fetch)>([\s\S]*?)<\/\1>/g;
  const reply = { id: input.replyId || uid(), role: "assistant", content: "", pending: true, model: input.modelLabel || "", at: Date.now(), working: [] };
  state.steps.push({ reply });
  await save();
  const msgs = input.messages.slice();
  let used = 0;
  for (let round = 0; round <= 3; round++) {
    if (await stopped()) { reply.pending = false; await finish("stopped"); }
    let last = 0;
    let r;
    try { r = await callModel(msgs, (full) => { reply.content = full; const now = Date.now(); if (now - last > 800) { last = now; save(); } }); }
    catch (e) { reply.pending = false; reply.error = e.message; reply.noKey = [404, 429, 503].includes(e.status); await finish("error", e.message); }
    reply.content = r.text;
    if (r.stop === "max_tokens") reply.content += "\n\n*The response reached its maximum length.*";
    if (!input.web || round === 3) break;
    const calls = [...reply.content.matchAll(TAG)].map((m) => ({ kind: m[1], arg: m[2].trim() })).filter((c) => c.arg && (c.kind === "search" || /^https?:\/\//i.test(c.arg))).slice(0, 6);
    if (!calls.length || used >= 6) break;
    const results = [];
    for (const c of calls) {
      used++;
      reply.working = [c.kind === "search" ? `Searching the web for “${c.arg.slice(0, 80)}”` : `Reading ${c.arg.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}`];
      await save();
      const q = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      try {
        if (c.kind === "search") {
          const w = await web(`/api/web/search?${new URLSearchParams({ q: c.arg, count: "8" })}`);
          results.push((w.results || []).length ? `<search-results query="${q(c.arg)}">\n${w.results.map((x, i) => `${i + 1}. ${x.title} — ${x.url}${x.snippet ? `\n   ${x.snippet}` : ""}`).join("\n")}\n</search-results>` : `<search-results query="${q(c.arg)}">\nNo results found.\n</search-results>`);
        } else {
          const w = await web(`/api/web/read?${new URLSearchParams({ url: c.arg })}`);
          results.push(`<page url="${q(w.url || c.arg)}" title="${q(w.title || "")}">\n${String(w.text || "").slice(0, 12000)}${w.truncated ? "\n\n[The page was longer; this is the start.]" : ""}\n</page>`);
        }
      } catch (e) {
        results.push(c.kind === "search" ? `<search-results query="${q(c.arg)}">\nSearch failed: ${q(e.message)}\n</search-results>` : `<page url="${q(c.arg)}">\nCouldn't read this page: ${q(e.message)}\n</page>`);
      }
    }
    reply.working = [];
    msgs.push({ role: "assistant", content: reply.content });
    msgs.push({ role: "user", content: results.join("\n\n") || "<search-results>No results found.</search-results>" });
    reply.content = "";
    await save();
  }
  reply.pending = false;
  reply.working = [];
  await finish("done");
}
if (input.kind === "chat") await chatRun().catch((e) => finish("error", e.message || String(e)));

// ---------- the loop ----------
const messages = checkpoint?.messages || input.messages.slice();
const turn = checkpoint?.turn || { continues: 0, emptyBuildRetries: 0 };
let nextStep = Math.max(1, Number(checkpoint?.nextStep || input.step) || 1);
checkpointData = () => ({ messages, turn, nextStep });
// notice: also shown as a quiet line in the conversation (reminders), not only inside the steps.
const pushAuto = (label, content, notice = false) => {
  const m = { id: uid(), role: "user", auto: true, autoLabel: label, ...(notice ? { notice: label } : {}), content, mode: input.mode, at: Date.now() };
  state.steps.push({ auto: m });
  messages.push({ role: "user", content });
};
// The page carries on with the same counters (nudges, continues), so a task isn't nudged twice as often.
async function finish(status, error = "") {
  state.status = status; state.error = error;
  const t = checkpointData?.().turn; // not set for FIZZ chat runs, which finish before the coding loop exists
  if (t) state.turn = { continues: t.continues || 0, nudges: t.nudges || 0 };
  await save(); process.exit(0);
}

try {
  for (let step = nextStep; ; step++) {
    if (await stopped()) await finish("paused");
    const reply = { id: uid(), role: "assistant", content: "", pending: true, mode: input.mode, step, model: input.modelLabel || "", at: Date.now(), cloud: true };
    state.steps.push({ reply });
    await save();
    let last = 0;
    let r;
    fitContext(messages);
    try {
      r = await callModelRetrying(messages, (full) => { reply.content = full; reply.retrying = ""; const now = Date.now(); if (now - last > 800) { last = now; save(); } }, async (ms, e) => {
        reply.content = "";
        reply.retrying = `${String(e.message || "The AI service is busy").replace(/\.$/, "")} — trying again in ${Math.round(ms / 1000)}s`;
        await save();
      });
    } catch (e) {
      // Out of retries: keep everything done so far and pause, so Resume carries on from this step.
      reply.pending = false;
      reply.retrying = "";
      reply.error = e.message;
      reply.soft = true;
      nextStep = step;
      await finish("paused", e.message);
    }
    reply.content = r.text;
    reply.pending = false;
    reply.retrying = "";
    if (r.switched) reply.note = r.switched;
    if (r.stop === "max_tokens") reply.cutOff = true;
    const parsed = C.parseReply(reply.content, { fences: reply.mode === "build", known: C.TOOL_TYPES });
    const editErrors = await applyReply(reply, parsed);
    attachPulled(reply);
    reply.tools = parsed.tools.map((t) => ({ ...t, status: "queued" }));
    await save();

    // Tools, in order; the first one the runner can't run (or that needs the user's OK) hands the task back.
    let handoff = false;
    for (const t of reply.tools) {
      if (!SUPPORTED.has(t.type) || !allowed(t)) { handoff = true; break; }
      t.status = "running";
      await save();
      try {
        const res = await runTool(t);
        t.result = res;
        t.status = res.ok === false ? "failed" : "done";
      } catch (e) {
        t.result = { ok: false, text: e.message || String(e) };
        t.status = "failed";
      }
      await save();
    }
    if (attachPulled(reply)) await save();
    messages.push({ role: "assistant", content: reply.content });
    if (handoff) await finish("handoff");

    const results = reply.tools.filter((t) => (t.status === "done" || t.status === "failed") && FEEDBACK.has(t.type));
    const errs = Object.entries(editErrors);
    const hasArtifacts = Boolean(parsed.files.some((x) => x.closed) || parsed.edits.length || parsed.tools.length);
    if (parsed.plan) turn.plan = parsed.plan;
    const open = (turn.plan || []).filter((x) => !x.done).map((x) => x.text);
    const next = C.nextStep({ mode: reply.mode, hasArtifacts, announced: C.announcesWork(parsed.prose), done: Boolean(parsed.done), openPlan: open.length, failed: results.filter((t) => t.status === "failed").length, cutOff: reply.cutOff, results: results.length, editErrors: errs.length, step, maxSteps: input.maxSteps || 40, turn });
    if (next.action === "nudge") {
      // It stopped before the task was done (said what it would do, left tasks open, or did nothing): continue.
      turn.nudges = (turn.nudges || 0) + 1;
      pushAuto(next.why === "plan" ? `${open.length} task${open.length === 1 ? " is" : "s are"} still open — continuing` : next.why === "announced" ? "Fizz Code said what it would do next — asked it to do it" : "Asked Fizz Code to do the work instead of describing it", C.nudgeText(next.why, { open, last: next.last, mode: reply.mode }), true);
      nextStep = step + 1;
      await save();
      continue;
    }
    // Checks run on the page (it imports the run, then verifies the files); a stop at the step limit or after the
    // last reminder is reported there too, with Keep going.
    if (next.action === "check" || next.action === "finish") await finish("done");
    turn.nudges = 0; // real progress: the reminders start again from zero

    const parts = results.map((t) => `<tool-result tool="${t.type}" request="${first(t.body || t.attrs.path || t.attrs.url || "").replace(/"/g, "&quot;").slice(0, 200)}" ok="${t.status === "done"}">\n${String(t.result?.text || "").slice(0, 12_000)}\n</tool-result>`);
    for (const [path, err] of errs) parts.push(`<tool-result tool="edit" request="${path}" ok="false">\n${err}\n</tool-result>`);
    let tail = C.CONTINUE_TAIL;
    if (next.cut) {
      turn.continues++;
      const unsaved = [...parsed.files, ...parsed.edits].filter((f) => !f.closed).map((f) => f.path);
      parts.unshift(`<tool-result tool="output-limit" ok="false">\nYour last reply hit the output length limit and was cut off${unsaved.length ? ` in the middle of ${unsaved.join(", ")} — that file was NOT saved` : ""}.\n</tool-result>`);
      tail = `Continue exactly where you stopped.${unsaved.length ? ` First write ${unsaved.join(", ")} again completely, from the first line, in a new <fizz-file> block.` : ""} Then carry on with the remaining tasks. Keep each reply to a few files.`;
    }
    pushAuto(next.cut ? "The reply was cut off — continuing" : `Sent ${parts.length} result${parts.length === 1 ? "" : "s"} back to Fizz Code`, `${parts.join("\n\n")}\n\n${tail}`);
    nextStep = step + 1;
    await save();
  }
} catch (e) {
  await finish("error", e.message || String(e));
}
