// Fizz AI proxy core, shared by the Netlify edge function and the Vercel function.
import { providerRetry } from "./agent-core.mjs";
// Streams completions from OpenRouter using the site owner's key, with a per-visitor daily quota.
// Host-specific pieces are passed in: env lookup, client IP and a quota counter `bump(key, limit) -> boolean`.
// Which AI service the site owner configured. OpenRouter wins if both keys are set.
// Google AI Studio (Gemini) is used through its OpenAI-compatible endpoint, so streaming works the same way.
export function aiBackend(env) {
  // Keep the existing production variable working while preserving the documented name.
  const openrouterKey = env("OPENROUTER_API_KEY") || env("OPENROUTER_KEY");
  if (openrouterKey) return { name: "openrouter", key: openrouterKey, url: "https://openrouter.ai/api/v1/chat/completions", model: env("FIZZ_DEFAULT_MODEL") || "z-ai/glm-4.6" };
  if (env("GEMINI_API_KEY")) return { name: "gemini", key: env("GEMINI_API_KEY"), url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: env("FIZZ_DEFAULT_MODEL") || "gemini-3.8-flash" };
  return null;
}

const err = (status, message, code) =>
  new Response(JSON.stringify({ error: { code, message } }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function cookie(req, name) {
  for (const part of (req.headers.get("cookie") || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

export async function handleChat(req, { env, ip, bump, run = null, account = null }) {
  if (req.method !== "POST") return err(405, "Use POST.", "method");
  // A cloud run (Fizz Code in the user's sandbox) has no page origin; it proves itself with its sealed run token.
  if (!run && req.headers.get("origin") !== new URL(req.url).origin) return err(403, "Not allowed.", "origin");
  const own = run?.ai || null; // the user's own provider, sealed in the run token
  const backend = own ? { name: own.kind === "anthropic" ? "anthropic" : "byo", key: own.key, url: own.url, model: own.model, headers: own.headers || {} } : aiBackend(env);
  if (!backend) return err(503, "Fizz AI isn't configured on this server yet.", "not_configured");

  let body;
  try {
    body = await req.json();
  } catch {
    return err(400, "Invalid request.", "bad_request");
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 200) return err(400, "Invalid messages.", "bad_request");
  if (JSON.stringify(body).length > 4_000_000) return err(413, "This conversation is too large. Start a new chat.", "too_large");

  // Per-visitor quota (anonymous id cookie + IP), reset daily (UTC).
  const limit = Number(env("FIZZ_DAILY_LIMIT") || 50);
  let uid = cookie(req, "fizz_uid");
  const headers = new Headers({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" });
  if (!uid || !/^[A-Za-z0-9_-]{16,64}$/.test(uid)) {
    uid = crypto.randomUUID().replace(/-/g, "");
    headers.append("Set-Cookie", `fizz_uid=${uid}; Path=/api; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`);
  }
  const day = new Date().toISOString().slice(0, 10);
  try {
    if (own) throw "skip"; // the user's own key: their provider's limits apply
    if (account) {
      // A signed-in RanEddie ID: the plan's daily allowance, then credits.
      if (!(await bump(`${day}/acct/${account.uid}`, account.limit))) {
        if (!(await account.spend())) {
          const msg = account.plan === "free"
            ? `You've used today's ${account.limit} free Fizz messages. Upgrade to Pro or buy credits in Settings → Plan, or come back tomorrow.`
            : `You've used today's ${account.limit} messages on your plan. Buy credits in Settings → Plan to keep going, or come back tomorrow.`;
          return err(429, msg, "quota");
        }
        headers.set("X-Fizz-Paid-With", "credits");
      }
      throw "skip";
    }
    const okUser = await bump(run ? `${day}/run/${run.u}` : `${day}/u/${uid}`, limit);
    const okIp = okUser && (await bump(`${day}/ip/${ip || "unknown"}`, limit * 3));
    if (!okUser || !okIp) return err(429, `You've used today's ${limit} free Fizz messages. Connect your own OpenRouter account in Settings to keep going, or come back tomorrow.`, "quota");
  } catch (e) {
    if (e !== "skip") console.error("quota store unavailable", e);
  }

  const allowed = (env("FIZZ_MODELS") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const model = own ? backend.model : allowed.includes(body.model) ? body.model : backend.model;

  // Coding turns ask for a steadier, lower temperature (0–1). Only on Fizz AI's own backend (OpenRouter / Gemini
  // accept it); a user's own provider may be a model that rejects anything but its default, so it's never sent there.
  const temp = Number(body.temperature);
  const temperature = !own && body.temperature != null && Number.isFinite(temp) ? { temperature: Math.min(1, Math.max(0, temp)) } : {};
  const call = (m) => backend.name === "anthropic" ? fetch(backend.url, {
    method: "POST",
    headers: { "x-api-key": backend.key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: JSON.stringify({ model: m, max_tokens: 32000, stream: true, system: String(body.system || "").slice(0, 200_000), messages: body.messages }),
    signal: req.signal,
  }).catch(() => null) : fetch(backend.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${backend.key}`, "Content-Type": "application/json", ...(backend.headers || {}), ...(backend.name === "openrouter" ? { "HTTP-Referer": new URL(req.url).origin, "X-Title": "Fizz" } : {}) },
    body: JSON.stringify({
      model: m,
      stream: true,
      max_tokens: Math.min(Number(env("FIZZ_MAX_TOKENS") || 16000), 32000),
      ...temperature,
      messages: [{ role: "system", content: String(body.system || "").slice(0, 200_000) }, ...body.messages],
      // Image and video models answer with media (OpenRouter sends it as delta.images / delta.videos).
      ...(/image|imagen|flux|dall-?e|gpt-image|seedream|nano-?banana|riverflow/i.test(m) ? { modalities: ["image", "text"] } : /veo|sora|kling|wan-?2|hailuo|video/i.test(m) ? { modalities: ["video", "text"] } : {}),
    }),
    signal: req.signal,
  }).catch(() => null);
  // A busy model is retried with a back-off (1s, then 3s, or a short Retry-After). A model that hit a daily /
  // free-tier limit, isn't available, or stays busy is replaced by the next one in FIZZ_FALLBACK_MODELS, and the
  // reply says so in the x-fizz-switch header ("from|to|why") so the page can show one quiet line.
  const fallbacks = own ? [] : (env("FIZZ_FALLBACK_MODELS") || "").split(",").map((x) => x.trim()).filter((x) => x && x !== model);
  const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
  let upstream = null, detail = "", used = model, firstWhy = "";
  chain: for (const [i, m] of [model, ...fallbacks].entries()) {
    for (let attempt = 0; ; attempt++) {
      upstream = await call(m);
      used = m;
      if (upstream?.ok || req.signal?.aborted) break chain;
      detail = upstream ? await upstream.text().catch(() => "") : "";
      const next = providerRetry({ status: upstream?.status || 0, message: detail || "network error", retryAfter: upstream?.headers.get("retry-after"), attempt, maxRetries: i === 0 ? 2 : 1, maxWaitMs: 4000 });
      if (next.action === "retry") { await pause(next.waitMs); continue; }
      if (next.action === "fail") break chain;
      if (i === 0) firstWhy = next.why;
      break; // try the next model
    }
  }
  if (!upstream) return err(502, "Couldn't reach the AI service. Please try again.", "upstream");
  if (!upstream.ok) {
    console.error(backend.name, upstream.status, detail.slice(0, 500));
    // Include the provider's short reason (e.g. "API key not valid", unknown model); it never contains the key.
    let reason = "";
    try { const d = JSON.parse(detail); reason = String((Array.isArray(d) ? d[0] : d)?.error?.message || "").slice(0, 200); } catch {}
    const daily = /per ?day|daily|free_tier|quota/i.test(detail);
    const msg = upstream.status === 429 && own ? (daily
      ? `Your own AI key reached its limit${/free_tier/i.test(detail) ? " (free tier: about 20 requests a day for this model)" : ""}. Pick another model in the model menu, wait for the limit to reset, or turn on billing for the key.${reason ? ` (${reason.split("\n")[0].slice(0, 140)})` : ""}`
      : `Your AI service is rate-limiting this key right now. Wait a minute and try again, or pick another model.${reason ? ` (${reason.split("\n")[0].slice(0, 140)})` : ""}`)
      : upstream.status === 429 ? "Fizz is very busy right now. Please try again in a moment." : upstream.status === 402 ? "Fizz AI is temporarily unavailable." : `The AI service returned an error${reason ? `: ${reason}` : ""}. Please try again.`;
    const res = err(upstream.status === 429 ? 429 : 502, msg, "upstream");
    const wait = upstream.headers.get("retry-after");
    if (wait) res.headers.set("Retry-After", wait);
    return res;
  }
  if (used !== model) headers.set("x-fizz-switch", [model, used, firstWhy || "busy"].join("|").replace(/[^\x20-\x7e]/g, ""));
  return new Response(upstream.body, { headers });
}
