/* Fizz core: storage, accounts (guest or RanEddie ID), theme, AI client. */
(function () {
  "use strict";

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { FIZZ.toast("Browser storage is full. Delete some chats or projects."); return false; } },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  /** The newest Gemini Flash model this API key can use (null when the list can't be read). */
  async function geminiFallback(key, not) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`);
    if (!r.ok) return null;
    const names = ((await r.json()).models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => String(m.name || "").replace(/^models\//, ""))
      .filter((n) => /^gemini-/.test(n) && n !== not && !/(preview|exp|tts|image|embedding|live|audio)/.test(n));
    const ver = (n) => parseFloat((/^gemini-(\d+(?:\.\d+)?)/.exec(n) || [])[1] || 0);
    const rank = (n) => (/-flash$/.test(n) ? 3 : /-flash-lite$/.test(n) ? 2 : /flash/.test(n) ? 1 : 0);
    names.sort((a, b) => rank(b) - rank(a) || ver(b) - ver(a));
    return names[0] || null;
  }

  // ---------- theme ----------
  function applyTheme(t) {
    const dark = t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  }
  const theme = {
    get: () => store.get("fizz.theme", "system"),
    set(t) { store.set("fizz.theme", t); applyTheme(t); },
    init() { applyTheme(this.get()); matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => applyTheme(this.get())); },
  };

  // ---------- accounts ----------
  // Fizz needs a RanEddie ID (Clerk, loaded by raneddie-id.js), the account for every RanEddie product.
  // Small settings sync to the account; chats and projects stay in this browser. Data from before
  // RanEddie ID (the guest's, or an older FIZZ-only account) is linked to the account on first sign-in.
  const users = () => store.get("fizz.users", {});
  const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
  const RID_USER = "fizz.rid.user";
  const RID_LINKS = "fizz.rid.links";

  function legacyUser() {
    const s = store.get("fizz.session", null);
    if (!s) return null;
    if (s.expires && s.expires < Date.now()) { store.del("fizz.session"); return null; }
    const u = users()[s.email];
    return u ? { id: u.id, name: u.name, email: u.email, created: u.created } : null;
  }

  /**
   * Which browser data a RanEddie ID uses. Decided once per device, the first time that account
   * signs in here, so nothing already in this browser is lost:
   * an older Fizz account with the same email, else the signed-in older account, else the guest's
   * chats and projects (moved to the account, so signing out leaves a clean guest), else a new store.
   */
  function dataKeyFor(rid) {
    const links = store.get(RID_LINKS, {});
    if (links[rid.id]) return links[rid.id];
    const sameEmail = rid.email && users()[rid.email.toLowerCase()];
    let key = sameEmail?.id || legacyUser()?.id;
    if (!key) {
      key = `rid_${rid.id}`;
      const guest = localStorage.getItem("fizz.data.guest");
      if (guest && !localStorage.getItem(`fizz.data.${key}`)) {
        try { localStorage.setItem(`fizz.data.${key}`, guest); localStorage.removeItem("fizz.data.guest"); } catch {}
      }
    }
    links[rid.id] = key;
    store.set(RID_LINKS, links);
    return key;
  }

  const auth = {
    /** The RanEddie ID last seen in this browser (kept up to date by raneddie-id.js). */
    rid: () => store.get(RID_USER, null),
    setRid(u) { if (u) store.set(RID_USER, u); else store.del(RID_USER); },
    /** Always returns a user: the RanEddie ID, an older local account, or a guest. */
    current() {
      const r = this.rid();
      if (r) return { id: dataKeyFor(r), name: r.name, email: r.email, rid: r, guest: false };
      const l = legacyUser();
      if (l) return { ...l, legacy: true, guest: false };
      return { id: "guest", name: "Guest", email: "", guest: true };
    },
    /**
     * Fizz and Fizz DEV need a RanEddie ID: without one, go to the RanEddie ID page and come back here.
     * Only when this deployment has no RanEddie ID configured (the page sets fizz.rid.off) do guests get in.
     */
    require() {
      const u = this.current();
      if (u.rid) return u;
      let off = false;
      try { off = sessionStorage.getItem("fizz.rid.off") === "1"; } catch {}
      if (off) return u;
      document.documentElement.style.visibility = "hidden";
      // Coming back from id.raneddie.com the session exists in Clerk before this page has seen it,
      // so ask Clerk first and only send the person to sign in when there really is no session.
      const go = () => location.replace(this.url("signin"));
      const waitForRid = (tries = 0) => {
        const rid = window.FIZZ && window.FIZZ.rid;
        if (!rid) return tries < 100 ? setTimeout(() => waitForRid(tries + 1), 50) : go();
        rid.reconcile().then(() => {
          // reconcile() stores the signed-in RanEddie ID (and may reload the page itself).
          if (!this.rid()) return go();
          setTimeout(() => location.reload(), 50);
        }, go);
      };
      waitForRid();
      throw new Error("checking RanEddie ID");
    },
    rename(name) {
      const me = legacyUser();
      if (!me) return;
      const all = users();
      all[me.email].name = name;
      store.set("fizz.users", all);
    },
    async signOut() {
      if (this.rid() && window.FIZZ.rid) return window.FIZZ.rid.signOut();
      store.del("fizz.session");
      try { window.FIZZ.conn?.google?.disconnect?.(); localStorage.removeItem("fizz.google"); } catch {}
      location.reload();
    },
    /** Link to the RanEddie ID page that returns here afterwards. mode: "signin" | "signup" | "forgot". */
    url(mode = "signin") {
      const back = location.pathname + location.search + location.hash;
      return `signin.html?mode=${mode}&redirect_url=${encodeURIComponent(back)}`;
    },
  };

  // ---------- per-user data ----------
  // One shared object per user, so Fizz and Fizz DEV running on the same page never overwrite each other.
  const dataCache = {};
  function loadData(user) {
    if (dataCache[user.id]) return dataCache[user.id];
    const d = (dataCache[user.id] = store.get(`fizz.data.${user.id}`, null) || {});
    d.settings = Object.assign({
      provider: "fizz", apiKey: "", openrouterKey: "", openrouterModel: "z-ai/glm-4.6",
      geminiKey: "", geminiModel: "gemini-3.8-flash", instructions: "",
      groqKey: "", groqModel: "llama-3.3-70b-versatile",
      zaiKey: "", zaiBaseUrl: "https://api.z.ai/api/paas/v4", zaiModel: "glm-4.6",
      requestyKey: "", requestyModel: "openai/gpt-4o-mini",
      deepseekKey: "", deepseekModel: "deepseek-chat",
      cerebrasKey: "", cerebrasModel: "llama-3.3-70b",
      togetherKey: "", togetherModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
      customOpenAIKey: "", customOpenAIBaseUrl: "", customOpenAIModel: "",
      model: "claude-opus-5-5", style: "balanced"
    }, d.settings || {});
    d.conversations ||= [];
    d.projects ||= [];
    return d;
  }
  const saveData = (user, d) => store.set(`fizz.data.${user.id}`, d);

  // A stream that goes silent (a dropped connection the browser never notices) must not hang Fizz forever.
  const IDLE_MS = 90_000;
  function readIdle(reader) {
    let timer;
    const idle = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reader.cancel().catch(() => {});
        reject(Object.assign(new Error("The AI stopped responding for 90 seconds. Press Retry to try again."), { status: 504 }));
      }, IDLE_MS);
    });
    return Promise.race([reader.read(), idle]).finally(() => clearTimeout(timer));
  }
  // Retry transient provider outages once, before streaming starts. Never retry an in-flight stream.
  const RETRYABLE_HTTP = new Set([408, 429, 500, 502, 503, 504, 529]);
  function retryDelay(ms, signal) {
    return new Promise((resolve, reject) => {
      let timer;
      const onAbort = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(new DOMException("The request was aborted.", "AbortError"));
      };
      timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      if (signal?.aborted) onAbort();
      else signal?.addEventListener("abort", onAbort, { once: true });
    });
  }
  async function fetchWithTransientRetry(url, init) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(url, init);
      // Fizz AI's own 429 is the daily allowance, not a hiccup: retrying won't help.
      if (attempt === 0 && RETRYABLE_HTTP.has(response.status) && !(response.status === 429 && String(url).startsWith("/api/ai/chat")) && !init.signal?.aborted) {
        try { await response.body?.cancel(); } catch {}
        await retryDelay(900, init.signal);
        continue;
      }
      return response;
    }
    throw new Error("The AI provider could not be reached.");
  }

  // ---------- AI (Anthropic Messages API, streamed) ----------
  const MODELS = [
    { id: "claude-opus-5-5", chat: "Fizz 1.0", dev: "Fizz Code 1.0", note: "Most capable — reasoning, writing and code" },
    { id: "claude-sonnet-5-5", chat: "Fizz Swift", dev: "Fizz Code Swift", note: "Fast and capable for everyday work" },
    { id: "claude-haiku-5-5", chat: "Fizz Lite", dev: "Fizz Lite", note: "Quickest for simple questions" },
  ];

  async function streamChat({ apiKey, model, system, messages, signal, onText }) {
    if (!apiKey) throw new Error("NO_KEY");
    const res = await fetchWithTransientRetry("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({ model, max_tokens: 32000, stream: true, system, messages }),
    }).catch((e) => {
      if (e.name === "AbortError") throw e;
      throw new Error("Couldn't reach the AI service. Check your internet connection.");
    });
    if (!res.ok) {
      let msg = `The AI service returned an error (${res.status}).`;
      try { msg = (await res.json()).error?.message || msg; } catch {}
      if (res.status === 401) msg = "Your API key was rejected. Check it in Settings.";
      if (res.status === 429) msg = "Too many requests right now. Wait a moment and try again.";
      if (res.status === 529 || res.status >= 500) msg = "The AI service is busy. Please try again.";
      throw new Error(msg);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "", text = "", stop = null;
    for (;;) {
      const { done, value } = await readIdle(reader);
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) !== -1) {
        const raw = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = raw.split("\n").find((l) => l.startsWith("data:"));
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line.slice(5)); } catch { continue; }
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") { text += ev.delta.text; onText?.(ev.delta.text, text); }
        else if (ev.type === "message_delta") stop = ev.delta?.stop_reason ?? stop;
        else if (ev.type === "error") throw new Error(ev.error?.message || "The AI service returned an error.");
      }
    }
    return { text, stop };
  }

  // ---------- server capabilities (Netlify Functions) ----------
  let statusPromise = null;
  function serverStatus(force) {
    if (!statusPromise || force) {
      // Signed in: send the RanEddie ID token so connections saved to the account count on this device too.
      // Only when RanEddie ID is already loaded: loading it needs this status first.
      const session = auth.rid() && window.Clerk?.session;
      const token = session ? Promise.race([session.getToken().catch(() => null), new Promise((r) => setTimeout(() => r(null), 1500))]) : Promise.resolve(null);
      statusPromise = token.then((t) => fetch("/api/status", { credentials: "same-origin", cache: "no-store", headers: t ? { Authorization: `Bearer ${t}` } : {} }))
        .then((r) => (r.ok && (r.headers.get("content-type") || "").includes("json") ? r.json() : null))
        .catch(() => null)
        .then((s) => s || { server: false, ai: { configured: false }, connections: {}, google: { configured: false } })
        .then((s) => (statusCache = s));
    }
    return statusPromise;
  }
  let statusCache = null;
  /** The last /api/status answer, or null before it arrives. */
  const serverStatusCached = () => statusCache;

  // ---------- OpenAI-compatible streaming (Fizz server proxy and OpenRouter) ----------
  /** Image/video generation models (OpenRouter and similar): they answer with media instead of (or with) text. */
  const MEDIA_MODEL_RE = /image|imagen|flux|dall-?e|gpt-image|seedream|nano-?banana|riverflow|veo|sora|kling|wan-?2|hailuo|video/i;
  const isMediaModel = (m) => MEDIA_MODEL_RE.test(String(m || ""));
  /** A generated image or video becomes a <fizz-media> tag in the reply text (shown by markdown()). */
  const mediaTag = (src, kind) => `\n\n<fizz-media kind="${kind || (/^data:video|\.(mp4|webm|mov)(\?|$)/i.test(src) ? "video" : "image")}" src="${String(src).replace(/"/g, "%22")}"></fizz-media>\n\n`;
  /** Google AI Studio image models (Gemini "image" / Imagen): their native API returns the picture as inline data. */
  async function geminiImage(headers, payload, signal, onText) {
    const key = String(headers.Authorization || headers.authorization || "").replace(/^Bearer\s+/i, "");
    const model = String(payload.model).replace(/^models\//, "");
    const parts = (c) => (typeof c === "string" ? [{ text: c }] : (c || []).map((p) => p.type === "image_url" ? (/^data:([^;]+);base64,(.*)$/.exec(p.image_url?.url || "") ? { inlineData: { mimeType: RegExp.$1, data: RegExp.$2 } } : { text: "" }) : { text: p.text || "" }));
    const msgs = (payload.messages || []).filter((m) => m.role !== "system");
    const sys = (payload.messages || []).find((m) => m.role === "system");
    let res;
    if (/^imagen/i.test(model)) {
      const prompt = [...msgs].reverse().find((m) => m.role === "user");
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predict`, { method: "POST", signal, headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify({ instances: [{ prompt: parts(prompt?.content).map((p) => p.text || "").join(" ").slice(0, 4000) }], parameters: { sampleCount: 1 } }) });
    } else {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: "POST", signal, headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify({ ...(sys ? { systemInstruction: { parts: [{ text: String(sys.content).slice(0, 20000) }] } } : {}), contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: parts(m.content) })), generationConfig: { responseModalities: ["TEXT", "IMAGE"] } }) });
    }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error?.message || `Google AI Studio returned an error (${res.status}).`);
    let text = "";
    const emit = (t) => { text += t; onText?.(t, text); };
    for (const p of j.candidates?.[0]?.content?.parts || []) { if (p.text) emit(p.text); else if (p.inlineData?.data) emit(mediaTag(`data:${p.inlineData.mimeType || "image/png"};base64,${p.inlineData.data}`, "image")); }
    for (const p of j.predictions || []) if (p.bytesBase64Encoded) emit(mediaTag(`data:${p.mimeType || "image/png"};base64,${p.bytesBase64Encoded}`, "image"));
    if (!text) emit("The model didn't return an image. Try describing it differently.");
    return { text, stop: "end_turn" };
  }
  async function streamOpenAI(url, headers, payload, signal, onText) {
    if (url.includes("generativelanguage") && isMediaModel(payload?.model) && /image|imagen|nano-?banana/i.test(payload.model)) return geminiImage(headers, payload, signal, onText);
    if (isMediaModel(payload?.model) && !payload.modalities && !url.includes("/api/ai/chat")) payload = { ...payload, modalities: /video|veo|sora|kling|wan-?2|hailuo/i.test(payload.model) ? ["video", "text"] : ["image", "text"] };
    const res = await fetchWithTransientRetry(url, { method: "POST", signal, credentials: "same-origin", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(payload) }).catch((e) => {
      if (e.name === "AbortError") throw e;
      throw new Error("Couldn't reach the AI service. Check your internet connection.");
    });
    if (!res.ok) {
      let msg = `The AI service returned an error (${res.status}).`, code = "";
      try { const j = await res.json(); msg = j.error?.message || msg; code = j.error?.code || ""; } catch {}
      const providerName =
        url.includes("generativelanguage") ? "Google AI Studio" :
        url.includes("openrouter.ai") ? "OpenRouter" :
        url.includes("api.groq.com") ? "Groq" :
        url.includes("api.z.ai") ? "Z.AI" :
        url.includes("requesty.ai") ? "Requesty AI" :
        url.includes("deepseek.com") ? "DeepSeek" :
        url.includes("cerebras.ai") ? "Cerebras" :
        url.includes("api.together.xyz") ? "Together AI" :
        url.includes("/api/ai/chat") ? "Fizz AI" : "The selected AI provider";
      if (res.status === 404 && url.startsWith("/api/ai/chat")) msg = "Fizz AI isn't available on this deployment. Check the Vercel deployment and AI environment variables.";
      else if (res.status === 429 && code === "quota") { /* the server's message says what to do */ }
      else if (res.status === 429) msg = `${providerName} is rate-limiting requests. Fizz retried once; wait a moment or choose another model.`;
      else if (res.status === 402) msg = `${providerName} reports a billing or credit limit. Check the provider account and usage limits.`;
      else if ((res.status === 401 || res.status === 403) && !url.startsWith("/api/ai/chat")) msg = `${providerName} rejected the API key or access to this model. Check the key and model permissions in Settings → AI.`;
      else if (res.status >= 500) msg = `${providerName} is temporarily unavailable (HTTP ${res.status}). Fizz retried once; try again or choose another model if it continues.`;
      if (url.includes("generativelanguage")) {
        if ((res.status === 400 && /api key/i.test(msg)) || res.status === 401 || res.status === 403) msg = "Google AI Studio rejected your API key. Check it in Settings → AI (aistudio.google.com → Get API key).";
        else if (res.status === 404) msg = `Google doesn't have the model "${payload.model}". Use Settings → AI → Load my models to select a supported model.`;
        else if (res.status === 429) msg = "Google AI Studio is rate-limiting this key. Fizz retried once; wait a moment or choose another available model.";
        else if (res.status >= 500) msg = `Google AI Studio is temporarily unavailable (HTTP ${res.status}). Fizz retried once; try again or select another model.`;
      }
      const e = new Error(msg);
      e.status = res.status;
      e.code = code; // "quota": the daily Fizz AI messages are used up — waiting won't help
      e.retryAfter = res.headers.get("retry-after");
      throw e;
    }
    // Fizz AI moved to a fallback model ("from|to|why"): one quiet line under the reply says so.
    const sw = (res.headers.get("x-fizz-switch") || "").split("|");
    const switched = sw.length === 3 && FIZZ.agentCore?.switchNote ? FIZZ.agentCore.switchNote(...sw) : "";
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "", text = "", stop = null;
    for (;;) {
      const { done, value } = await readIdle(reader);
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let ev;
        try { ev = JSON.parse(data); } catch { continue; }
        if (ev.error) throw new Error(ev.error.message || "The AI service returned an error.");
        const ch = ev.choices?.[0];
        const delta = ch?.delta?.content;
        if (delta) { text += delta; onText?.(delta, text); }
        for (const [list, kind] of [[ch?.delta?.images || ch?.message?.images, "image"], [ch?.delta?.videos || ch?.message?.videos, "video"]]) {
          for (const it of Array.isArray(list) ? list : []) {
            const src = it?.image_url?.url || it?.video_url?.url || it?.url || "";
            if (!/^(data:(image|video)\/[\w.+-]+;base64,|https:\/\/)/.test(src)) continue;
            const add = mediaTag(src, kind);
            text += add; onText?.(add, text);
          }
        }
        if (ch?.finish_reason) stop = ch.finish_reason === "length" ? "max_tokens" : ch.finish_reason === "content_filter" ? "refusal" : "end_turn";
      }
    }
    return { text, stop, switched };
  }

  const stripMedia = (t) => String(t || "").replace(/<fizz-media\s+kind="(image|video)"[^>]*>(?:<\/fizz-media>)?/g, "[$1 generated]");
  function toOpenAI(m) {
    if (m.role === "assistant") return { role: "assistant", content: stripMedia(m.content) };
    const parts = [];
    for (const a of m.attachments || []) {
      if (a.type === "image") parts.push({ type: "image_url", image_url: { url: `data:${a.mime};base64,${a.data}` } });
      else parts.push({ type: "text", text: `<attachment name="${a.name}">\n${a.text}\n</attachment>` });
    }
    parts.push({ type: "text", text: m.content || "(see attachments)" });
    return { role: "user", content: parts };
  }

  /** OpenAI-compatible providers from Settings → AI. */
  function compatibleProviders(settings) {
    const compatible = {
      groq: { key: settings.groqKey, model: settings.groqModel || "llama-3.3-70b-versatile", url: "https://api.groq.com/openai/v1/chat/completions" },
      zai: { key: settings.zaiKey, model: settings.zaiModel || "glm-4.6", url: settings.zaiBaseUrl || "https://api.z.ai/api/paas/v4" },
      requesty: { key: settings.requestyKey, model: settings.requestyModel || "openai/gpt-4o-mini", url: "https://router.requesty.ai/v1/chat/completions", headers: { "HTTP-Referer": location.origin, "X-Title": "Fizz" } },
      deepseek: { key: settings.deepseekKey, model: settings.deepseekModel || "deepseek-chat", url: "https://api.deepseek.com/v1/chat/completions" },
      cerebras: { key: settings.cerebrasKey, model: settings.cerebrasModel || "llama-3.3-70b", url: "https://api.cerebras.ai/v1/chat/completions" },
      together: { key: settings.togetherKey, model: settings.togetherModel || "meta-llama/Llama-3.3-70B-Instruct-Turbo", url: "https://api.together.xyz/v1/chat/completions" },
    };
    if (settings.provider === "custom-openai") {
      compatible["custom-openai"] = {
        key: settings.customOpenAIKey,
        model: settings.customOpenAIModel,
        url: settings.customOpenAIBaseUrl,
      };
    }
    return compatible;
  }
  /**
   * Where a cloud run sends model calls for these settings: the user's own provider ({ kind, url, key, model, headers }),
   * null for Fizz AI, or { missing: true } when a key is missing. Used only for runs in the user's sandbox; the key is
   * sealed by the server and never reaches the sandbox.
   */
  function aiTarget(settings) {
    if (settings.provider === "anthropic") return settings.apiKey ? { kind: "anthropic", url: "https://api.anthropic.com/v1/messages", key: settings.apiKey, model: settings.model || MODELS[0].id } : { missing: true };
    if (settings.provider === "gemini") return settings.geminiKey ? { kind: "openai", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: settings.geminiKey, model: settings.geminiModel || "gemini-3.8-flash" } : { missing: true };
    if (settings.provider === "openrouter") return settings.openrouterKey ? { kind: "openai", url: "https://openrouter.ai/api/v1/chat/completions", key: settings.openrouterKey, model: settings.openrouterModel || "z-ai/glm-4.6", headers: { "X-Title": "Fizz" } } : { missing: true };
    const p = compatibleProviders(settings)[settings.provider];
    if (p) {
      let url = String(p.url || "").trim().replace(/\/+$/, "");
      if (!p.key || !p.model || !/^https:\/\//i.test(url)) return { missing: true };
      if (!url.endsWith("/chat/completions")) url += "/chat/completions";
      return { kind: "openai", url, key: p.key, model: p.model, headers: Object.fromEntries(Object.entries(p.headers || {}).filter(([k]) => k !== "HTTP-Referer")) };
    }
    return null;
  }
  /** Streams a reply using the provider chosen in Settings → AI. */
  async function aiStream(settings, { system, messages, signal, onText, model, temperature }) {
    // Sent only where providers accept it (Fizz AI / OpenRouter / Gemini); others keep their default.
    const temp = Number.isFinite(temperature) ? { temperature } : {};
    const history = messages.filter((m) => !m.error && (m.role === "user" || m.content));
    if (settings.provider === "anthropic") {
      if (!settings.apiKey) throw new Error("NO_KEY");
      return streamChat({ apiKey: settings.apiKey, model: model || settings.model, system, messages: history.map(toApiContent), signal, onText });
    }
    if (settings.provider === "gemini") {
      if (!settings.geminiKey) throw new Error("NO_KEY");
      // Google AI Studio's OpenAI-compatible endpoint, called straight from the browser with the user's key.
      const ask = (m) => streamOpenAI("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", { Authorization: `Bearer ${settings.geminiKey}` }, { model: m, stream: true, ...temp, messages: [{ role: "system", content: system }, ...history.map(toOpenAI)] }, signal, onText);
      const wanted = settings.geminiModel || "gemini-3.8-flash";
      try { return await ask(wanted); }
      catch (e) {
        // Google retires models: switch to the newest Flash this key can use, remember it, and try once more.
        if (e.status !== 404) throw e;
        const next = await geminiFallback(settings.geminiKey, wanted).catch(() => null);
        if (!next) throw e;
        settings.geminiModel = next; // the live settings object: saved with the next change
        toast(`“${wanted}” isn't available on Google any more — using ${next}.`);
        return ask(next);
      }
    }
    if (settings.provider === "openrouter") {
      if (!settings.openrouterKey) throw new Error("NO_KEY");
      return streamOpenAI("https://openrouter.ai/api/v1/chat/completions", { Authorization: `Bearer ${settings.openrouterKey}`, "X-Title": "Fizz" }, { model: settings.openrouterModel || "z-ai/glm-4.6", stream: true, ...temp, messages: [{ role: "system", content: system }, ...history.map(toOpenAI)] }, signal, onText);
    }

    // OpenAI-compatible providers share the same streaming protocol. Keys stay in local
    // settings and are sent only to the endpoint selected below; none are uploaded to Fizz.
    const compatible = compatibleProviders(settings);
    const provider = compatible[settings.provider];
    if (provider) {
      if (!provider.key) throw new Error("NO_KEY");
      if (!provider.model) throw new Error("Add the model ID in Settings → AI.");
      let url = String(provider.url || "").trim().replace(/\/+$/, "");
      if (!/^https:\/\//i.test(url)) throw new Error("Enter a valid HTTPS base URL in Settings → AI.");
      if (!url.endsWith("/chat/completions")) url += "/chat/completions";
      return streamOpenAI(url, { Authorization: `Bearer ${provider.key}`, ...(provider.headers || {}) }, { model: provider.model, stream: true, messages: [{ role: "system", content: system }, ...history.map(toOpenAI)] }, signal, onText);
    }
    // Signed in: the account's plan decides the daily allowance (then credits), in every Fizz app.
    const ridToken = window.FIZZ?.auth?.rid?.() ? await window.FIZZ?.rid?.token?.().catch(() => null) : null;
    return streamOpenAI("/api/ai/chat", ridToken ? { Authorization: `Bearer ${ridToken}` } : {}, { system, messages: history.map(toOpenAI), ...temp }, signal, onText);
  }

  function providerLabel(settings, product = "chat") {
    const names = { groq: settings.groqModel, zai: settings.zaiModel, requesty: settings.requestyModel, deepseek: settings.deepseekModel, cerebras: settings.cerebrasModel, together: settings.togetherModel, "custom-openai": settings.customOpenAIModel };
    if (settings.provider === "openrouter") return settings.openrouterModel || "OpenRouter";
    if (settings.provider === "gemini") return settings.geminiModel || "Gemini";
    if (settings.provider === "anthropic") return (MODELS.find((m) => m.id === settings.model) || MODELS[0])[product];
    if (names[settings.provider]) return names[settings.provider] || settings.provider;
    return product === "dev" ? "Fizz Code 1.0" : "Fizz 1.0";
  }

  // ---------- OpenRouter OAuth (PKCE, fully in the browser) ----------
  const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  async function openrouterConnect() {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    sessionStorage.setItem("fizz.or.verifier", verifier);
    sessionStorage.setItem("fizz.or.return", location.pathname.split("/").pop() || "chat.html");
    const cb = new URL(location.pathname, location.origin);
    cb.searchParams.set("openrouter", "callback");
    location.href = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(cb.toString())}&code_challenge=${challenge}&code_challenge_method=S256`;
  }
  /** Completes the OpenRouter redirect if this page load is the callback. Returns the new key or null. */
  async function openrouterFinish() {
    const u = new URL(location.href);
    const code = u.searchParams.get("code");
    if (u.searchParams.get("openrouter") !== "callback" || !code) return null;
    const verifier = sessionStorage.getItem("fizz.or.verifier");
    history.replaceState(null, "", u.pathname + u.hash);
    sessionStorage.removeItem("fizz.or.verifier");
    if (!verifier) throw new Error("The OpenRouter sign-in expired. Please try again.");
    const res = await fetch("https://openrouter.ai/api/v1/auth/keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.key) throw new Error(j.error?.message || "OpenRouter didn't return a key.");
    return j.key;
  }

  // ---------- attachments ----------
  async function readAttachment(file) {
    if (file.size > 5 * 1024 * 1024) throw new Error(`"${file.name}" is larger than 5 MB.`);
    if (/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
      const dataUrl = await new Promise((r, j) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = j; fr.readAsDataURL(file); });
      return { type: "image", name: file.name, mime: file.type, data: String(dataUrl).split(",")[1] };
    }
    const text = await file.text();
    if (text.includes("\u0000")) throw new Error(`"${file.name}" isn't a supported file. Use images, text or code files.`);
    return { type: "text", name: file.name, text: text.slice(0, 200000) };
  }
  /** The attachments waiting in a composer: images as thumbnails (like a phone's share sheet), other files as chips. */
  /** Logo <img> that tries each URL in turn and ends with the name's first letter. */
  function logoImg(name, urls, cls = "app-mark") {
    const list = (urls || []).filter(Boolean);
    const letter = `<span class="app-ic" aria-hidden="true">${esc(String(name || "?").slice(0, 1))}</span>`;
    if (!list.length) return letter;
    return `<img class="${esc(cls)}" src="${esc(list[0])}" data-srcs="${esc(list.slice(1).join(" "))}" data-letter="${esc(String(name || "?").slice(0, 1))}" alt="${esc(name)} logo" loading="lazy" referrerpolicy="no-referrer" onerror="FIZZ.logoNext(this)" />`;
  }
  function logoNext(img) {
    const rest = (img.dataset.srcs || "").split(" ").filter(Boolean);
    if (rest.length) { img.dataset.srcs = rest.slice(1).join(" "); img.src = rest[0]; return; }
    const span = document.createElement("span"); span.className = "app-ic"; span.setAttribute("aria-hidden", "true"); span.textContent = img.dataset.letter || "?";
    img.replaceWith(span);
  }
  const faviconUrls = (domain) => (domain ? [`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`, `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`] : []);
  function pendingHtml(list) {
    return (list || []).map((a, i) => a.type === "image" && a.data
      ? `<span class="att-thumb"><img src="data:${esc(a.mime)};base64,${a.data}" alt="${esc(a.name)}" /><button type="button" class="att-x" data-rm="${i}" aria-label="Remove ${esc(a.name)}"><svg viewBox="0 0 24 24" class="i"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>`
      : `<span class="chip">${esc(a.name)}<button type="button" data-rm="${i}" aria-label="Remove ${esc(a.name)}"><svg viewBox="0 0 24 24" class="i"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>`).join("");
  }
  function toApiContent(m) {
    if (m.role === "assistant") return { role: "assistant", content: stripMedia(m.content) };
    const parts = [];
    for (const a of m.attachments || []) {
      if (a.type === "image") parts.push({ type: "image", source: { type: "base64", media_type: a.mime, data: a.data } });
      else parts.push({ type: "text", text: `<attachment name="${a.name}">\n${a.text}\n</attachment>` });
    }
    parts.push({ type: "text", text: m.content || "(see attachments)" });
    return { role: "user", content: parts };
  }

  // ---------- markdown ----------
  // Logos in replies: <fizz-logo name="gmail"/> or <fizz-logo domain="stripe.com"/> → the brand's icon, inline.
  const LOGO_RE = /<fizz-logo\s+(?:name|domain|site)="([^"]{1,80})"\s*\/?>(?:<\/fizz-logo>)?/g;
  const LOGO_ALIASES = { gmail: "mail.google.com", "google calendar": "calendar.google.com", calendar: "calendar.google.com", "google docs": "docs.google.com", docs: "docs.google.com", "google sheets": "sheets.google.com", sheets: "sheets.google.com", "google forms": "forms.google.com", forms: "forms.google.com", "google keep": "keep.google.com", keep: "keep.google.com", "google slides": "slides.google.com", slides: "slides.google.com", "google drive": "drive.google.com", drive: "drive.google.com", "google meet": "meet.google.com", meet: "meet.google.com", youtube: "youtube.com", google: "google.com", github: "github.com", vercel: "vercel.com", canva: "canva.com", shopify: "shopify.com", whatsapp: "whatsapp.com", stripe: "stripe.com", notion: "notion.so", slack: "slack.com", figma: "figma.com", openai: "openai.com", chatgpt: "chatgpt.com", claude: "claude.ai", anthropic: "anthropic.com", gemini: "gemini.google.com", supabase: "supabase.com", netlify: "netlify.com", instagram: "instagram.com", facebook: "facebook.com", x: "x.com", twitter: "x.com", linkedin: "linkedin.com", tiktok: "tiktok.com", apple: "apple.com", microsoft: "microsoft.com", outlook: "outlook.com", roblox: "roblox.com", discord: "discord.com", spotify: "spotify.com", amazon: "amazon.com", paypal: "paypal.com", clerk: "clerk.com", cloudflare: "cloudflare.com", firebase: "firebase.google.com", wix: "wix.com", wordpress: "wordpress.com", zoom: "zoom.us", trello: "trello.com", jira: "atlassian.com", npm: "npmjs.com", python: "python.org", react: "react.dev", "next.js": "nextjs.org", nextjs: "nextjs.org", tailwind: "tailwindcss.com" };
  // Google's own product icons (the favicon service shows a plain "G" for every *.google.com app).
  const GP = (n, v) => `https://fonts.gstatic.com/s/i/productlogos/${n}_2020q4/v${v}/web-96dp/logo_${n}_2020q4_color_2x_web_96dp.png`;
  const LOGO_URLS = { "mail.google.com": GP("gmail", 1), "calendar.google.com": GP("calendar", 2), "docs.google.com": GP("docs", 1), "sheets.google.com": GP("sheets", 1), "slides.google.com": GP("slides", 1), "drive.google.com": GP("drive", 2), "meet.google.com": GP("meet", 1), "forms.google.com": GP("forms", 1), "keep.google.com": GP("keep", 1) };
  const logoUrls = (d) => [LOGO_URLS[d], ...faviconUrls(d)].filter(Boolean);
  function logoDomain(v) {
    const k = String(v || "").trim().toLowerCase();
    const d = LOGO_ALIASES[k] || k.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : "";
  }
  const LOGO_PROMPT = 'LOGOS: when you name an app, service, company or website in a list or heading, put its real logo instead of an emoji: <fizz-logo name="gmail"/> (known names: gmail, calendar, docs, sheets, slides, drive, meet, youtube, github, vercel, canva, shopify, whatsapp, stripe, notion, slack, figma…) or <fizz-logo domain="example.com"/> for anything else, e.g. "### <fizz-logo name="gmail"/> Gmail". Never inside code blocks.';
  function markdown(text) {
    if (!window.marked || !window.DOMPurify) return esc(text).replace(/\n/g, "<br>");
    if (window.FIZZ?.interactive && /<fizz-(quiz|widget)\b/.test(text)) { const r = window.FIZZ.interactive.render(text, markdown); if (r !== null) return r; }
    const media = [];
    if (String(text).includes("<fizz-media")) text = String(text).replace(/<fizz-media\s+kind="(image|video)"\s+src="([^"]+)"\s*(?:\/>|><\/fizz-media>)/g, (_m, kind, src) => {
      if (!/^(data:(image|video)\/[\w.+-]+;base64,[A-Za-z0-9+/=]+|https:\/\/[^\s"<>]+)$/.test(src)) return "";
      media.push([kind, src]); return `\n\nFIZZMEDIA${media.length - 1}X\n\n`;
    });
    const logos = [];
    if (String(text).includes("<fizz-logo")) text = String(text).split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part.replace(LOGO_RE, (_m, v) => { const d = logoDomain(v); if (!d) return ""; logos.push([v, d]); return `FIZZLOGO${logos.length - 1}X`; }))).join("");
    const html = marked.parse(text, { gfm: true });
    let clean = DOMPurify.sanitize(html, { FORBID_TAGS: ["style", "iframe", "form", "img"], FORBID_ATTR: ["style"] });
    if (media.length) clean = clean.replace(/(?:<p>)?FIZZMEDIA(\d+)X(?:<\/p>)?/g, (_m, i) => {
      const [kind, src] = media[i] || [];
      if (!src) return "";
      const name = `fizz-${kind}-${i}.${kind === "video" ? "mp4" : (/^data:image\/(\w+)/.exec(src)?.[1] || "png").replace("jpeg", "jpg")}`;
      const el = kind === "video" ? `<video class="gen-media" src="${esc(src)}" controls playsinline preload="metadata"></video>` : `<img class="gen-media" src="${esc(src)}" alt="Generated image" loading="lazy" />`;
      return `<figure class="gen-figure">${el}<figcaption><a class="btn btn-outline btn-sm" href="${esc(src)}" download="${esc(name)}">Download</a></figcaption></figure>`;
    });
    if (logos.length) clean = clean.replace(/FIZZLOGO(\d+)X/g, (_m, i) => { const [n, d] = logos[i] || []; return d ? logoImg(n, logoUrls(d), "md-logo") : ""; });
    // Each paragraph, heading, list and table takes its own direction from its first letter, so Hebrew stays
    // right-to-left and English left-to-right even when a reply mixes both. Code stays left-to-right (CSS).
    clean = clean.replace(/<(p|li|h[1-6]|ul|ol|blockquote|table|dl|dt|dd|td|th)(?=[\s>])(?![^>]*\sdir=)/g, '<$1 dir="auto"');
    return clean.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer nofollow" ');
  }

  function toast(msg) {
    let t = document.getElementById("fizz-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "fizz-toast";
      t.className = "fizz-toast";
      t.setAttribute("role", "status");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2800);
  }

  function download(name, content, type = "application/json") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- in-page switch between Fizz and Fizz DEV (no reload) ----------
  const APP_PAGES = { chat: "chat.html", dev: "dev.html" };
  const appHooks = { chat: [], dev: [] };
  const app = {
    current: () => document.documentElement.dataset.app || "chat",
    onShow(name, fn) { appHooks[name].push(fn); },
    switch(name, payload, { push = true } = {}) {
      if (!APP_PAGES[name]) return;
      const root = document.documentElement;
      const same = app.current() === name;
      if (push && !same) {
        const hash = name === "chat" ? store.get("fizz.chat.last", "") : "";
        history.pushState({ app: name }, "", APP_PAGES[name] + (hash ? `#${hash}` : ""));
      }
      const apply = () => {
        root.dataset.app = name;
        document.querySelectorAll("[data-switch]").forEach((a) => a.classList.toggle("on", a.dataset.switch === name));
        appHooks[name].forEach((fn) => { try { fn(payload); } catch (e) { console.error(e); } });
      };
      if (same) return apply();
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (document.startViewTransition && !reduce) document.startViewTransition(apply);
      else apply();
    },
  };
  if (document.documentElement.dataset.app) {
    document.addEventListener("click", (e) => {
      const a = e.target.closest("a[data-switch]");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      app.switch(a.dataset.switch);
    });
    document.addEventListener("DOMContentLoaded", () => document.querySelectorAll("[data-switch]").forEach((a) => a.classList.toggle("on", a.dataset.switch === app.current())));
    window.addEventListener("popstate", () => app.switch(/\/dev(\.html)?$/.test(location.pathname) ? "dev" : "chat", null, { push: false }));
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ".") { e.preventDefault(); app.switch(app.current() === "dev" ? "chat" : "dev"); }
    });
  }

  window.FIZZ = { aiTarget, pendingHtml, logoImg, logoNext, LOGO_PROMPT, isMediaModel, stripMedia, faviconUrls, app, serverStatus, serverStatusCached, aiStream, providerLabel, openrouterConnect, openrouterFinish, toOpenAI, store, esc, uid, theme, auth, loadData, saveData, MODELS, streamChat, readAttachment, toApiContent, markdown, toast, download, validEmail };
  theme.init();
})();
