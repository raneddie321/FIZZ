import { env, error, getBigCookie, getCookie, json, readJson, sameOrigin, seal, unseal } from "../netlify/lib/util.mjs";
import { requireUser } from "../netlify/lib/auth.mjs";
import { clerkConfigured } from "../netlify/lib/clerk.mjs";
import { canUseDevInBrowser, planOf } from "../netlify/lib/plans.mjs";
import { quotaCounter, today } from "../netlify/lib/kv.mjs";
import { Sandbox } from "@vercel/sandbox";
import { agentPoll, agentResume, agentStart, agentStop, clone, cloneStatus, gitPush, look, run, sandboxEnabled, setSandboxModule, stop, wait } from "../netlify/lib/sandbox.mjs";
import { randomBytes } from "node:crypto";

// Imported statically so Vercel bundles the SDK with this function.
setSandboxModule({ Sandbox });

/** Vercel only: Fizz Code's Linux sandbox. */
import { vaultIn } from "../netlify/lib/vault.mjs";

// The user's GitHub connection (for private repositories) may live in their account rather than this browser.
export async function POST(original) {
  const req = (await vaultIn(original).catch(() => ({ req: original }))).req;
  if (!sandboxEnabled()) return error(503, "The sandbox isn't turned on for this site (FIZZ_SANDBOX=on in Vercel).", "not_configured");
  if (!sameOrigin(req)) return error(403, "Not allowed.");
  const who = await requireUser(req);
  if (who.response) return who.response;
  // Fizz DEV in the cloud is part of Pro and up; Free runs Fizz DEV on the user's own computer (desktop app / CLI).
  if (clerkConfigured() && !canUseDevInBrowser(await planOf(who.userId))) return error(402, "Fizz DEV in the cloud is part of Pro. On the Free plan, use the Fizz desktop app or CLI.", "plan");
  try {
    const body = await readJson(req, 4_500_000);
    const projectId = String(body.projectId || "").replace(/[^\w-]/g, "").slice(0, 64);
    if (!projectId) return error(400, "Missing project.");
    const args = { userId: who.userId, projectId };
    if (body.action === "run") {
      const cmd = String(body.cmd || "").slice(0, 2000);
      if (!cmd.trim()) return error(400, "Missing command.");
      if (!(await quotaCounter()(`${today()}/sandbox/${who.userId}`, Number(env("FIZZ_SANDBOX_LIMIT") || 60)))) return error(429, "You've reached today's sandbox limit. Try again tomorrow.", "quota");
      return json(await run({ ...args, files: body.files || {}, cmd, background: Boolean(body.background) }));
    }
    if (body.action === "wait") return json(await wait({ ...args, cmdId: String(body.cmdId || "") }));
    // A big repository that lives in the sandbox: clone it once, then look at it (tree, grep, read) without running user code.
    if (body.action === "clone") {
      if (!(await quotaCounter()(`${today()}/sandbox/${who.userId}`, Number(env("FIZZ_SANDBOX_LIMIT") || 60)))) return error(429, "You've reached today's sandbox limit. Try again tomorrow.", "quota");
      const gh = unseal(getBigCookie(req, "fizz_gh")); // the user's own GitHub connection, for private repositories
      return json(await clone({ ...args, url: String(body.url || ""), branch: String(body.branch || ""), token: gh?.t || "" }));
    }
    if (body.action === "clone-status") return json(await cloneStatus(args));
    if (body.action === "look") {
      if (!(await quotaCounter()(`${today()}/sandbox-look/${who.userId}`, Number(env("FIZZ_SANDBOX_LOOK_LIMIT") || 2000)))) return error(429, "You've reached today's limit for looking at repositories in the sandbox.", "quota");
      return json(await look({ ...args, kind: String(body.kind || ""), pattern: String(body.pattern || ""), path: String(body.path || ""), glob: String(body.glob || "").slice(0, 200), ignoreCase: Boolean(body.ignoreCase), max: body.max, paths: Array.isArray(body.paths) ? body.paths.map(String) : [] }));
    }
    if (body.action === "stop") return json(await stop(args));
    if (body.action === "git-push") return json(await gitPush({ ...args, branch: String(body.branch || ""), message: String(body.message || "") }));
    // Fizz Code's cloud runner: the task keeps going in the sandbox when the page is closed.
    if (body.action === "agent-start") {
      if (!(await quotaCounter()(`${today()}/sandbox/${who.userId}`, Number(env("FIZZ_SANDBOX_LIMIT") || 60)))) return error(429, "You've reached today's sandbox limit. Try again tomorrow.", "quota");
      const runId = randomBytes(10).toString("hex");
      const input = runInput(body.run || {});
      // The runner gets a limited token for model calls and web searches, valid for up to 24 hours of long-running work.
      // A key the user brought (Settings → AI) travels sealed inside it: the sandbox never sees it.
      const token = seal({ kind: "run", u: who.userId, p: projectId, r: runId, ai: aiTarget(body.ai), exp: Date.now() + 24 * 3600_000 });
      return json(await agentStart({ ...args, files: body.files || {}, input, runId, token, origin: new URL(req.url).origin, remote: Boolean(body.remote) }));
    }
    if (body.action === "agent-poll") return json(await agentPoll({ ...args, runId: String(body.runId || ""), from: Number(body.from) || 0 }));
    if (body.action === "agent-stop") return json(await agentStop({ ...args, runId: String(body.runId || "") }));
    if (body.action === "agent-resume") {
      if (!(await quotaCounter()(`${today()}/sandbox/${who.userId}`, Number(env("FIZZ_SANDBOX_LIMIT") || 60)))) return error(429, "You've reached today's sandbox limit. Try again tomorrow.", "quota");
      const runId = String(body.runId || "");
      const token = seal({ kind: "run", u: who.userId, p: projectId, r: runId, ai: aiTarget(body.ai), exp: Date.now() + 24 * 3600_000 });
      return json(await agentResume({ ...args, runId, token, origin: new URL(req.url).origin }));
    }
    return error(400, "Unknown action.");
  } catch (e) {
    console.error("[sandbox]", e);
    return error(e.status || 502, e.message || "The sandbox failed.");
  }
}

/** What the runner needs from the page, trimmed to sane sizes. */
function runInput(r) {
  const str = (v, n) => String(v ?? "").slice(0, n);
  const messages = (Array.isArray(r.messages) ? r.messages : []).slice(-200).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: typeof m.content === "string" ? m.content.slice(0, 400_000) : Array.isArray(m.content) ? m.content.slice(0, 20) : "" }));
  const perm = r.perm && typeof r.perm === "object" ? r.perm : {};
  return {
    kind: r.kind === "chat" ? "chat" : "dev", web: Boolean(r.web), replyId: str(r.replyId, 60).replace(/[^\w-]/g, ""),
    system: str(r.system, 400_000), messages, mode: ["build", "plan", "ask", "do"].includes(r.mode) ? r.mode : "build",
    step: Math.max(1, Math.min(40, Number(r.step) || 1)), maxSteps: Math.max(1, Math.min(200, Number(r.maxSteps) || 40)),
    model: str(r.model, 200), modelLabel: str(r.modelLabel, 120),
    // Coding turns ask Fizz AI for a steadier temperature; the context size the user set, if any.
    ...(Number.isFinite(Number(r.temperature)) && r.temperature !== null && r.temperature !== "" ? { temperature: Math.min(1, Math.max(0, Number(r.temperature))) } : {}),
    ...(Number(r.contextWindow) >= 2000 ? { contextWindow: Math.round(Number(r.contextWindow)) } : {}),
    perm: { mode: ["auto", "ask", "plan", "read-only"].includes(perm.mode) ? perm.mode : "auto", rules: perm.rules || null, project: perm.project || null, projectTrusted: Boolean(perm.projectTrusted) },
  };
}
/** The user's own AI provider (Settings → AI), if they use one: an OpenAI-compatible endpoint or Anthropic. */
function aiTarget(a) {
  if (!a || typeof a !== "object" || !a.key) return null;
  const url = String(a.url || "");
  if (!/^https:\/\/[^/\s]+\//.test(url)) return null;
  return { kind: a.kind === "anthropic" ? "anthropic" : "openai", url: url.slice(0, 300), key: String(a.key).slice(0, 400), model: String(a.model || "").slice(0, 200), headers: a.headers && typeof a.headers === "object" ? Object.fromEntries(Object.entries(a.headers).slice(0, 5).map(([k, v]) => [String(k).slice(0, 60), String(v).slice(0, 300)])) : {} };
}
