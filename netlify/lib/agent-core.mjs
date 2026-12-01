// Fizz agent core: the parts of Fizz Code's agent that don't need a page — reading tool tags out of a reply,
// working out what a message wants, deciding whether an action is allowed, and deciding what the loop does next.
// The browser gets the same code as static-site/assets/agent-core.js (run `node scripts/build-agent-core.mjs`
// after editing); the server will run it for automation. Keep it free of imports, DOM and Node APIs.

// ---------------- tool tags ----------------
export const TOOL_TYPES = ["run", "sandbox", "search", "fetch", "browser", "screenshot", "export", "attach", "ask", "build", "push", "memory", "collect", "pay", "google", "remember", "api", "mcp", "tree", "grep", "read", "symbols", "git", "canva", "shopify", "whatsapp"];
const TOOL_RE = /<fizz-([a-z]+)\b((?:\s+[a-zA-Z][\w-]*\s*=\s*"[^"]*")*)\s*(\/>|>([\s\S]*?)(<\/fizz-\1>|$))/g;
const ATTR_RE = /([a-zA-Z][\w-]*)\s*=\s*"([^"]*)"/g;
const unescapeAttr = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Pulls tool tags out of the prose. Unclosed tags (still streaming) are hidden but not returned. */
export function parseTools(prose, known = TOOL_TYPES) {
  const types = known instanceof Set ? known : new Set(known);
  const tools = [];
  const out = String(prose ?? "").replace(TOOL_RE, (m, type, rawAttrs, end, body, close) => {
    if (!types.has(type)) return m;
    const attrs = {};
    for (const [, k, v] of rawAttrs.matchAll(ATTR_RE)) attrs[k] = unescapeAttr(v);
    const closed = end === "/>" || Boolean(close);
    if (closed) tools.push({ type, attrs, body: (body || "").trim() });
    return "";
  });
  return { prose: out, tools: tools.slice(0, 20) };
}

// ---------------- what a message wants ----------------
/** build | plan | ask | do — what the message wants, in English and Hebrew. */
export function detectMode(text, { hasFiles = false } = {}) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return "build";
  if (/^(plan|make a plan|just plan)\b|^(תכנן|תתכנן|תכין תוכנית|תעשה תוכנית)/.test(t)) return "plan";
  const build = /\b(build|make|create|add|fix|change|update|implement|write|refactor|redesign|design|generate|convert|rename|remove|delete|style|improve|translate|deploy)\b|(^|\s)(תבנה|תבני|בנה|תעשה|תעשי|תיצור|צור|תוסיף|תוסיפי|תתקן|תקן|תשנה|תעדכן|תכתוב|תעצב|תמחק|תסדר|תשפר|תהפוך|תמיר|תתרגם)(\s|$)/.test(t);
  const doTask = /\b(sign (me )?up|register|log ?in|send (an? |the )?(email|message)|reply to|upload|post (it|this|to)|book|order|buy|schedule|go to|open (the )?(site|website|page)|get me (an? )?(api )?key|in my (gmail|calendar|drive|notion|inbox))\b|(תירשם|תרשום אותי|תרשמי|תשלח|תעלה ל|תפרסם|תזמין|תקבע|תיכנס ל|תכנס ל|תביא לי|במייל שלי|ביומן שלי|בדרייב|בנושן|בג'ימייל)/.test(t);
  const question = /\?\s*$/.test(t) || /^(what|why|how|when|where|which|who|whose|is|are|was|can you (tell|explain)|could you explain|does|do i|did|explain|tell me|should|would|am i)\b/.test(t)
    || /^(מה|למה|מדוע|איך|כיצד|מתי|איפה|היכן|איזה|איזו|אילו|מי|האם|תסביר|תגיד לי|תגיד|כמה|יש לי|אני מחובר|תבדוק מה|תבדוק למה|תבדוק אם|בדוק מה|בדוק למה|תראה לי מה|מה זה)/.test(t);
  const askToBuild = /^(can|could|would) you (please )?(build|make|create|add|fix|change|write|design)\b|^(תוכל|תוכלי|אתה יכול|את יכולה) (לבנות|ליצור|להוסיף|לתקן|לשנות|לכתוב)/.test(t);
  if (doTask) return "do";
  if (question && !askToBuild) return "ask";
  if (build) return "build";
  // A statement with no clear verb: a project to work on gets the build agent, otherwise just answer.
  return hasFiles || /אתר|אפליקציה|משחק|website|app|game|page/.test(t) ? "build" : "ask";
}

/** A rough token count (no tokenizer in the browser): good enough to know when a chat needs compacting. */
export const estimateTokens = (text) => Math.ceil(String(text || "").length / 3.6);

// ---------------- permissions ----------------
export const PERM_KINDS = ["read", "edit", "run", "network", "browser", "git-push", "deploy", "mcp", "outbound", "device"];
export const PERM_MODES = ["auto", "ask", "plan", "read-only"];
/** Kinds that change something outside the conversation. */
const CHANGES = new Set(["edit", "run", "git-push", "deploy", "mcp", "outbound", "device"]);
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** "run:npm run *" → { kind: "run", pattern: "npm run *" }; a bare kind means everything of that kind. */
export function parseRule(rule) {
  const s = squash(rule);
  if (!s || s.startsWith("#")) return null;
  const i = s.indexOf(":");
  const kind = (i < 0 ? s : s.slice(0, i)).trim().toLowerCase();
  if (!PERM_KINDS.includes(kind)) return null;
  const pattern = i < 0 ? "*" : s.slice(i + 1).trim() || "*";
  return { kind, pattern, text: `${kind}:${pattern}` };
}
/** { allow, ask, deny } with only well-formed rules, without duplicates. */
export function normalizeRules(rules) {
  const out = { allow: [], ask: [], deny: [] };
  for (const list of Object.keys(out)) {
    const seen = new Set();
    for (const raw of Array.isArray(rules?.[list]) ? rules[list] : []) {
      const r = parseRule(raw);
      if (r && !seen.has(r.text)) { seen.add(r.text); out[list].push(r.text); }
    }
  }
  return out;
}
const globRe = (glob) => new RegExp(`^${squash(glob).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\?/g, ".")}$`);
const wildcardOnly = (pattern) => /^[*?\s]*$/.test(pattern);

/**
 * The parts of a command line that run on their own: "a && b; c | d" → [a, b, c, d], plus what's inside $(…) and
 * backticks. Leading VAR=value, sudo, env, nohup, time and command are dropped so a rule sees the real command.
 */
export function splitCommand(cmd) {
  const s = String(cmd ?? "");
  const parts = [];
  let cur = "", quote = "", subst = 0;
  const push = () => { parts.push(cur); cur = ""; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { cur += c; if (c === quote && s[i - 1] !== "\\") quote = ""; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    // $( … ) stays with its command (its inside is added below); bare ( … ) is a subshell.
    if (c === "$" && s[i + 1] === "(") { subst++; cur += "$("; i++; continue; }
    if (c === ")" && subst) { subst--; cur += c; continue; }
    if (c === "\n" || c === ";" || c === "(" || c === ")") { push(); continue; }
    if (c === "&" || c === "|") { if (s[i + 1] === c) i++; push(); continue; }
    cur += c;
  }
  push();
  for (const m of s.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) parts.push(m[1] ?? m[2]);
  const strip = (p) => {
    let t = squash(p);
    for (let n = 0; n < 6; n++) {
      const next = t.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+|(?:sudo|env|nohup|time|command|exec)\s+(?:-\S+\s+)*)/, "");
      if (next === t) break;
      t = next;
    }
    return t;
  };
  return [...new Set(parts.map(strip).filter(Boolean))];
}

/** Commands that only look: they run in read-only and plan mode. Anything that writes a file (>) doesn't count. */
const READ_ONLY_CMD = /^(?:ls|ll|cat|head|tail|wc|grep|rg|find|pwd|echo|printf|diff|stat|file|du|df|which|whoami|date|printenv|tree|sort|uniq|cut|jq|basename|dirname|realpath|true|test|git (?:status|log|diff|show|branch|remote|rev-parse|ls-files|blame|describe)|npm (?:ls|list|view|outdated|-v|--version)|node (?:-v|--version)|python3? (?:-V|--version))(?=\s|$)/;
export const readOnlyCommand = (cmd) => {
  const parts = splitCommand(cmd);
  return parts.length > 0 && parts.every((p) => READ_ONLY_CMD.test(p) && !/[>]|\s-(?:delete|exec|execdir|ok|i)\b|\s--in-place\b|\s-o\s/.test(p));
};

/** Does one rule cover this action? Paths also match by file name when the pattern has no slash. */
export function ruleMatches(rule, kind, target) {
  const r = typeof rule === "string" ? parseRule(rule) : rule;
  if (!r || r.kind !== kind) return false;
  const re = globRe(r.pattern);
  const t = squash(target);
  if (re.test(t)) return true;
  if ((kind === "edit" || kind === "read") && !r.pattern.includes("/")) return re.test(t.split("/").pop());
  return false;
}
const firstMatch = (rules, kind, targets, every = false) => {
  for (const rule of rules) {
    const hit = every ? targets.every((t) => ruleMatches(rule, kind, t)) : targets.some((t) => ruleMatches(rule, kind, t));
    if (hit) return rule;
  }
  if (!every || targets.length < 2) return null;
  // A compound command is allowed when every part is covered by some allow rule.
  return targets.every((t) => rules.some((rule) => ruleMatches(rule, kind, t))) ? rules.find((rule) => targets.some((t) => ruleMatches(rule, kind, t))) : null;
};

const MODE_NOTE = {
  "read-only": "Read-only mode is on: Fizz can read and search, but not change files, run commands or send anything.",
  plan: "Plan mode is on: nothing changes until you approve the plan.",
};

/**
 * May the agent do this?  → { decision: "allow" | "ask" | "deny", why, rule?, message }
 *   mode          "auto" | "ask" | "plan" | "read-only"
 *   rules         the user's { allow, ask, deny }
 *   project       the project's rules; its allow list only counts when projectTrusted
 *   kind, target  what is being done, e.g. "run" + the command, "edit" + the path, "mcp" + "server:tool"
 *   outbound      it sends, posts, pays or deletes somewhere: always asks
 *   softAsk       the tool would like to ask (e.g. the first call to a server); an allow rule can skip it
 *   readOnly      the action only looks (a browser "read", a search)
 *   planApproved  plan mode, and the user approved the plan this turn
 */
export function decidePermission({ mode = "auto", rules, project, projectTrusted = false, kind, target = "", outbound = false, softAsk = false, readOnly = false, planApproved = false } = {}) {
  const user = normalizeRules(rules), proj = normalizeRules(project);
  const targets = kind === "run" ? splitCommand(target) : [squash(target)];
  if (!targets.length) targets.push("");
  const m = PERM_MODES.includes(mode) ? mode : "auto";

  const denied = firstMatch([...user.deny, ...proj.deny], kind, targets) || (outbound ? firstMatch([...user.deny, ...proj.deny], "outbound", targets) : null);
  if (denied) return { decision: "deny", why: "rule", rule: denied, message: `Blocked by the permission rule “deny ${denied}”.` };

  const locked = m === "read-only" || (m === "plan" && !planApproved);
  if (locked) {
    const looks = !outbound && (readOnly || kind === "read" || kind === "network" || (kind === "run" && readOnlyCommand(target)));
    if (!looks && (CHANGES.has(kind) || kind === "browser" || outbound)) return { decision: "deny", why: "mode", message: MODE_NOTE[m] };
  }
  if (outbound) return { decision: "ask", why: "outbound", message: "This sends, posts, pays or deletes something, so Fizz always asks first." };

  const asks = firstMatch([...user.ask, ...proj.ask], kind, targets);
  if (asks) return { decision: "ask", why: "rule", rule: asks, message: `The rule “ask ${asks}” says to ask first.` };

  const usable = (list) => (kind === "device" ? list.filter((r) => !wildcardOnly(parseRule(r).pattern)) : list);
  const allowed = firstMatch(usable([...user.allow, ...(projectTrusted ? proj.allow : [])]), kind, targets, true);
  if (allowed) return { decision: "allow", why: "rule", rule: allowed, message: `Allowed by the rule “allow ${allowed}”.` };

  if (kind === "device") return { decision: "ask", why: "device", message: "Controlling a device always asks unless a specific rule allows it." };
  if (softAsk) return { decision: "ask", why: "first-use", message: "First use: Fizz asks once." };
  if (m === "ask" && !readOnly && (CHANGES.has(kind) || kind === "browser") && !(kind === "run" && readOnlyCommand(target))) {
    return { decision: "ask", why: "mode", message: "Ask mode is on: Fizz asks before it changes or runs anything." };
  }
  return { decision: "allow", why: "default", message: "" };
}

// ---------------- the loop ----------------
/** The model said it would do the work instead of doing it ("I'll create index.html…"). */
export const narratesWork = (prose) => /\b(?:i(?:'| a)m going to|i(?:'| a)ll|now i|let me|i will|creating|writing|going to create|going to write)\b/i.test(prose || "")
  && /\b(?:file|index\.html|\.css|\.js|component|implement|create|write|run|execute)\b/i.test(prose || "");

// The reply ends by saying what it will do next ("Now I'll create…", "Next, let me run the tests.") without doing it.
const ANNOUNCE_RE = /\b(?:i(?:'|’)ll|i will|i(?:'|’)m going to|i am going to|i(?:'|’)m about to|i shall|let me|let(?:'|’)s|we(?:'|’)ll|now i|next,? i|i need to|going to (?:create|write|add|build|fix|run|update|implement|make|set ?up|install|test|check))\b/i;
const ANNOUNCE_HE_RE = /אני (?:אצור|אכתוב|אבנה|אתקן|אריץ|אוסיף|אעדכן|אבדוק|אמשיך|אתחיל|הולך ל|עומד ל)|(?:עכשיו|כעת|בשלב הבא|ואז)\s+(?:אצור|אכתוב|אבנה|אתקן|אריץ|אוסיף|אעדכן|אבדוק|אמשיך|אתחיל)|בואו? נ(?:יצור|כתוב|בנה|תקן|ריץ|וסיף|עדכן|בדוק|משיך|תחיל)/;
// Endings that sound like "I'll…" but only offer more help to the user.
const POLITE_RE = /\b(?:let me know|feel free|happy to|glad to|if you(?:'d| would)? like|if you want|if needed|would you like|want me to|should i|shall i|i(?:'|’)ll be here)\b/i;
/** True when the reply ends by announcing work instead of doing it, or ends on a colon ("Here is the file:"). */
export function announcesWork(prose) {
  const text = String(prose || "").replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/[*_`#>]+/g, "").trim();
  if (!text) return false;
  if (/:\s*$/.test(text)) return true;
  const sentences = text.split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.at(-1).endsWith("?")) return false; // a question for the user
  return sentences.slice(-2).some((s) => !POLITE_RE.test(s) && (ANNOUNCE_RE.test(s) || ANNOUNCE_HE_RE.test(s)));
}

// `<fizz-done>summary</fizz-done>`: the model's explicit "the task is finished".
const DONE_TAG_RE = /<fizz-done\s*\/>|<fizz-done>([\s\S]*?)(?:<\/fizz-done>|$)/g;
/** Takes the done tag out of a reply (its summary stays as text) → { text, done: { summary } | null }. */
export function splitDone(text) {
  let done = null;
  const out = String(text || "").replace(DONE_TAG_RE, (_m, body = "") => { done = { summary: String(body).trim().slice(0, 2000) }; return String(body).trim(); });
  return { text: out, done };
}

/**
 * After a reply's tools ran, what the loop does next:
 *   finish (why: question | approval | stopped | limit | blocked) · nudge (why: nothing | announced | plan) ·
 *   check (run the project's checks, then finish) · continue (send the tool results back)
 * A build task ends only when the model says <fizz-done>, or when it wrote work, announced nothing more and its
 * task list has no open items. Otherwise it is nudged to do the next step (at most `maxNudges` times in a row).
 * `cut`: the reply hit its length limit. `narrationFailed`: it stopped without ever doing anything.
 */
export function nextStep({ asked = false, waiting = false, stopped = false, mode = "build", hasArtifacts = false, announced = false, done = false, openPlan = 0, failed = 0, cutOff = false, results = 0, editErrors = 0, step = 1, maxSteps = 40, maxContinues = 4, maxNudges = 3, turn = {} } = {}) {
  if (asked || waiting || stopped) return { action: "finish", why: asked ? "question" : waiting ? "approval" : "stopped", cut: false, narrationFailed: false };
  const nudges = Math.max(Number(turn.nudges) || 0, Number(turn.emptyBuildRetries) || 0), continues = Number(turn.continues) || 0;
  const build = mode === "build";
  const cut = Boolean(cutOff && build);
  if (cut) return continues >= maxContinues || step >= maxSteps ? { action: "finish", why: "limit", cut, narrationFailed: false } : { action: "continue", cut, narrationFailed: false };
  // Said it's done and nothing failed in this reply: check the work, then finish.
  if (done && !editErrors && !failed) return { action: "check", cut, narrationFailed: false };
  if (results || editErrors) return step >= maxSteps ? { action: "finish", why: "limit", cut, narrationFailed: false } : { action: "continue", cut, narrationFailed: false };
  // Build (Fizz Code) and Do (the personal agent) keep working until the task is done; Ask and Plan answer once.
  if ((!build && mode !== "do") || done) return { action: "check", cut, narrationFailed: false };
  const why = build && !hasArtifacts ? "nothing" : announced ? "announced" : openPlan > 0 ? "plan" : "";
  if (!why) return { action: "check", cut, narrationFailed: false };
  if (nudges < maxNudges && step < maxSteps) return { action: "nudge", why, last: nudges + 1 >= maxNudges, cut, narrationFailed: false };
  return { action: "finish", why: step >= maxSteps ? "limit" : "blocked", reason: why, cut, narrationFailed: why === "nothing" };
}

/** The automatic follow-up when a reply stopped before the task was done. `open`: the task list's open items. */
export function nudgeText(why, { open = [], last = false, mode = "build" } = {}) {
  const exit = "If the whole task is already finished and checked, reply with only <fizz-done>what changed and how you checked it</fizz-done>.";
  const how = mode === "do"
    ? "Use a tool now (the browser, a connected app, search or the terminal)."
    : "Use a tool now: write a file with <fizz-file path=\"…\">…</fizz-file>, change one with <fizz-edit>, or run a command with <fizz-run>.";
  const head = why === "plan" && open.length
    ? `Continue. Your task list still has ${open.length} open item${open.length === 1 ? "" : "s"}: ${open.slice(0, 5).map((t, i) => `${i + 1}) ${t}`).join(" ")}. Do the next one now.`
    : why === "announced" ? "Continue. You said what you would do next but didn't do it. Do it now in this reply — don't describe it."
    : "Continue. Your last reply didn't change a file or call a tool, so nothing happened. Do the next step now — don't describe it.";
  return `${head} ${how} ${exit}${last ? " This is the last automatic reminder: if something blocks you, say exactly what it is inside <fizz-done>." : ""}`;
}

/** Sent with tool results: keep going, and how to say the task is finished. */
export const CONTINUE_TAIL = "Continue with the next step. If something failed, read the error, fix the cause and try again. When every task is done and checked, reply with the updated <fizz-plan> and <fizz-done>what changed and how you checked it</fizz-done>.";

/** What the user sees when the loop gave up nudging. */
export const BLOCKED_NOTE = {
  nothing: "Fizz Code stopped without doing the work (it kept describing it). Press Keep going, or pick a stronger model in Settings → AI.",
  announced: "Fizz Code stopped after announcing its next step three times without doing it. Press Keep going to continue.",
  plan: "Fizz Code stopped with tasks still open in its list. Press Keep going to continue.",
};

// ---------------- model calls that fail ----------------
/** A Retry-After header (seconds or an HTTP date) in milliseconds; 0 when there is none. */
export function retryAfterMs(value, now = Date.now()) {
  if (value == null || value === "") return 0;
  const s = Number(value);
  if (Number.isFinite(s)) return Math.max(0, Math.round(s * 1000));
  const at = Date.parse(String(value));
  return Number.isFinite(at) ? Math.max(0, at - now) : 0;
}
/** "Per day" / free-tier / out-of-credit limits: retrying the same model won't help, another one might. */
export const isQuotaError = (message = "") => /per[ -_]?day|daily|free[ -_]?tier|free-models-per|quota|insufficient[ _](?:credits?|balance|funds|quota)|out of credits|billing/i.test(String(message));
const BUSY = new Set([408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529]);
/**
 * A failed model call → { action: "retry", waitMs } (same model after a back-off of 1s, 3s, 9s or what
 * Retry-After asks) · { action: "switch" } (quota, an unknown model, or still busy: try the next model) · { action: "fail" }
 * (a bad key, a bad request). `attempt` is how many retries this model already had.
 */
export function providerRetry({ status = 0, message = "", retryAfter = null, attempt = 0, maxRetries = 3, maxWaitMs = 30_000, backoff = [1000, 3000, 9000] } = {}) {
  const msg = String(message || "");
  if (isQuotaError(msg) || status === 402) return { action: "switch", why: "quota", waitMs: 0 };
  if (status === 404 || /no endpoints found|model[^.]{0,40}(?:not found|not exist|unavailable|deprecated)|unknown model/i.test(msg)) return { action: "switch", why: "model", waitMs: 0 };
  const transient = BUSY.has(status) || (!status && /timed? ?out|overloaded|temporarily|rate[ -]?limit|try again|network|fetch failed|econnreset|socket|connection|terminated|aborted/i.test(msg)) || /overloaded|temporarily unavailable|rate[ -]?limit/i.test(msg);
  if (!transient) return { action: "fail", why: "fatal", waitMs: 0 };
  if (attempt >= maxRetries) return { action: "switch", why: "busy", waitMs: 0 };
  const asked = retryAfterMs(retryAfter);
  if (asked > maxWaitMs) return { action: "switch", why: "busy", waitMs: 0 };
  return { action: "retry", why: "busy", waitMs: Math.max(backoff[Math.min(attempt, backoff.length - 1)], asked) };
}
/** One quiet line when Fizz moved to another model: "Switched to GLM 4.6 — Kimi K2 is busy". */
export function switchNote(from, to, why = "busy") {
  const BRANDS = { glm: "GLM", gpt: "GPT", deepseek: "DeepSeek", qwen: "Qwen", kimi: "Kimi", gemini: "Gemini", claude: "Claude", llama: "Llama", mistral: "Mistral", grok: "Grok", minimax: "MiniMax" };
  const name = (id) => String(id || "").split("/").pop().replace(/[-_:]+/g, " ").replace(/\b([a-z][a-z0-9]*)/g, (w) => BRANDS[w] || w[0].toUpperCase() + w.slice(1)).trim() || "another model";
  return `Switched to ${name(to)} — ${name(from)} ${why === "quota" ? "reached its limit" : why === "model" ? "isn't available" : "is busy"}`;
}

// ---------------- long conversations ----------------
const CONTEXT_SIZES = [
  [/gemini/, 1_000_000],
  [/claude/, 200_000],
  [/glm-(?:4\.[6-9]|[5-9])/, 200_000],
  [/deepseek/, 64_000],
  [/gemma|mixtral|llama-?3-8b|llama3-8b/, 8_000],
];
/**
 * How many tokens the model can take in. An explicit setting wins; then a size written in the model's name
 * ("-32768", "-128k"); then what's known about the family; otherwise 128k. Guessing low only compacts earlier;
 * guessing high is caught by the "too long" retry.
 */
export function contextSize(model, override) {
  const set = Number(override);
  if (set >= 2000) return Math.round(set);
  const m = String(model || "").toLowerCase();
  const exact = /(?:^|[-_/:.])(8192|16384|32768|65536|131072|262144)(?=$|[-_/:.])/.exec(m);
  if (exact) return Number(exact[1]);
  const k = /(?:^|[-_/:.])(\d{1,4})k(?=$|[-_/:.])/.exec(m);
  if (k && +k[1] >= 4 && +k[1] <= 2000) return +k[1] * 1000;
  for (const [re, n] of CONTEXT_SIZES) if (re.test(m)) return n;
  return 128_000;
}

/** The provider said the conversation doesn't fit the model (or the request is too large for it). */
export function isContextOverflow(err) {
  const status = Number(err?.status) || 0;
  if (status && ![400, 413, 422, 500].includes(status)) return false;
  return /context[\s_-]?(?:length|window|size|limit)|maximum context|context_length_exceeded|too many (?:input )?tokens|token limit|tokens? (?:limit )?exceed|exceeds? (?:the )?(?:maximum|max|model|context)|prompt is too long|input is too long|request too large|reduce the (?:length|size)|too long for (?:this|the) model/i.test(String(err?.message || err || ""));
}

// Content may be text or a list of parts ({ type: "text" | "image_url" | "image", … }); an image costs a flat 1500.
const partsTokens = (c) => (Array.isArray(c) ? c.reduce((n, p) => n + (p?.type === "text" ? estimateTokens(p.text) : 1500), 0) : estimateTokens(c));
const tokensOf = (m) => partsTokens(m?.content) + (m?.attachments || []).reduce((n, a) => n + (a.type === "image" ? 1500 : estimateTokens(a.text)), 0);
/** Tokens in a list of chat messages (text, plus a flat cost per image). */
export const messagesTokens = (messages) => (messages || []).reduce((n, m) => n + tokensOf(m), 0);

/**
 * Which messages to summarise and which to keep as they are: at least the last `keep`, starting at an assistant
 * message — the summary takes the place of a user message, so roles still alternate, and a reply stays with the
 * tool results that follow it. null when there is nothing worth summarising.
 */
export function compactPlan(messages, keep = 6) {
  const n = messages?.length || 0;
  if (n < keep + 2) return null;
  let cut = n - keep;
  while (cut > 0 && messages[cut].role !== "assistant") cut--;
  if (cut < 2) { cut = n - keep; while (cut < n - 1 && messages[cut].role !== "assistant") cut++; }
  if (cut < 2 || cut >= n - 1) return null;
  return { older: messages.slice(0, cut), kept: messages.slice(cut), olderTokens: messagesTokens(messages.slice(0, cut)) };
}

/** What the summariser is told: fixed sections, so the next context finds things where it expects them. */
export const SUMMARY_SYSTEM = [
  "You summarise a coding session so the work can continue in a fresh context. Write these sections in this order, at most 450 words in total, as plain text:",
  "GOAL — what the user wants built, in one or two sentences.",
  "DECISIONS — choices and preferences the user stated (design, tech, wording, things to avoid).",
  "FILES — each file that was created or changed, with one line on what it does now.",
  "OPEN — bugs, errors and unfinished parts, with the exact error text when it is known.",
  "NEXT — the next steps, in order.",
  "Keep names, paths, URLs, numbers and the user's own wording exact. Leave out a section's content only if there is none (write “none”). Don't add advice or greetings. Write in the language the user writes in.",
].join("\n");

/** The older messages as a transcript for the summariser, within a size the model can read. */
export function summaryTranscript(messages, { proseOf = (m) => m.content, maxChars = 120_000, files = [] } = {}) {
  const who = (m) => (m.summary ? "EARLIER SUMMARY" : m.role === "user" ? (m.auto ? "TOOL RESULTS" : "USER") : "Fizz CODE");
  const body = (messages || []).map((m) => `${who(m)}: ${String(proseOf(m) || m.content || "")}`.slice(0, 6000)).join("\n\n");
  const list = files.length ? `\n\nFILES CHANGED IN THESE MESSAGES: ${[...new Set(files)].slice(0, 80).join(", ")}` : "";
  // The start (the goal) and the end (where things stand) matter most.
  const room = Math.max(4000, maxChars - list.length);
  const text = body.length <= room ? body : `${body.slice(0, Math.round(room * 0.35))}\n\n[… middle left out …]\n\n${body.slice(-Math.round(room * 0.6))}`;
  return text + list;
}

/**
 * Last resort when the chat still doesn't fit and can't be summarised: shorten long messages (keeping their start
 * and end), and if that changes nothing, keep only the last few with a note. → { messages, changed }
 */
export function shrinkMessages(messages, { max = 4000, keepLast = 2, note = "Earlier messages were left out to fit this model's context." } = {}) {
  const list = messages || [];
  let changed = false;
  const out = list.map((m, i) => {
    if (typeof m.content !== "string") return m; // text + images: kept whole
    const text = m.content;
    if (i >= list.length - keepLast || text.length <= max) return m;
    changed = true;
    return { ...m, content: `${text.slice(0, Math.round(max * 0.6))}\n\n[… shortened to fit the model's context …]\n\n${text.slice(-Math.round(max * 0.25))}` };
  });
  if (changed) return { messages: out, changed };
  if (list.length <= 4) return { messages: list, changed: false }; // too short to drop anything
  let cut = list.length - 4;
  while (cut < list.length - 1 && list[cut].role !== "assistant") cut++;
  return { messages: [{ role: "user", summary: true, content: note }, ...list.slice(cut)], changed: true };
}

// ---------------- looking around a project ----------------
/** Above this a project gets an index in the prompt instead of every file. */
export const BIG_PROJECT = { files: 80, chars: 120_000 };
export const isBigProject = ({ files = 0, chars = 0 } = {}) => files > BIG_PROJECT.files || chars > BIG_PROJECT.chars;
const human = (n) => (n < 1000 ? `${n} B` : n < 1_000_000 ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} kB` : `${(n / 1_000_000).toFixed(1)} MB`);
const cleanPath = (p) => String(p || "").replace(/^\.?\/+/, "").replace(/\/+$/, "").replace(/^\.$/, "");

/**
 * The files as an indented tree with sizes. entries: [{ path, size }]. Folders deeper than `depth` are folded to
 * "name/ (N files, size)"; the listing stops at `max` lines and says how to see the rest.
 */
export function treeText(entries, { path = "", depth = 3, max = 400 } = {}) {
  const base = cleanPath(path);
  const under = (entries || []).filter((e) => !base || e.path === base || e.path.startsWith(`${base}/`));
  if (!under.length) return base ? `Nothing at ${base}.` : "The project has no files.";
  const root = { dirs: new Map(), files: [], count: 0, size: 0 };
  for (const e of under) {
    const rel = base ? e.path.slice(base.length + 1) : e.path;
    if (!rel) { root.files.push({ name: e.path.split("/").pop(), size: e.size || 0 }); root.count++; root.size += e.size || 0; continue; }
    const parts = rel.split("/");
    let node = root;
    node.count++; node.size += e.size || 0;
    for (const dir of parts.slice(0, -1)) {
      if (!node.dirs.has(dir)) node.dirs.set(dir, { dirs: new Map(), files: [], count: 0, size: 0 });
      node = node.dirs.get(dir);
      node.count++; node.size += e.size || 0;
    }
    node.files.push({ name: parts.at(-1), size: e.size || 0 });
  }
  const lines = [];
  let cut = false;
  const walk = (node, level) => {
    const pad = "  ".repeat(level);
    for (const [name, dir] of [...node.dirs].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (lines.length >= max) { cut = true; return; }
      if (level + 1 >= depth) { lines.push(`${pad}${name}/ (${dir.count} file${dir.count === 1 ? "" : "s"}, ${human(dir.size)})`); continue; }
      lines.push(`${pad}${name}/`);
      walk(dir, level + 1);
    }
    for (const f of node.files.sort((a, b) => a.name.localeCompare(b.name))) {
      if (lines.length >= max) { cut = true; return; }
      lines.push(`${pad}${f.name}  ${human(f.size)}`);
    }
  };
  walk(root, 0);
  const head = `${base || "."}/ — ${root.count} file${root.count === 1 ? "" : "s"}, ${human(root.size)}`;
  return `${head}\n${lines.join("\n")}${cut ? `\n… more not shown: ask for a folder (path="…") or a smaller depth.` : ""}`;
}

/** Lines of a text with their numbers. range: "120-260", "120" (from there) or empty (from the top). */
export function readLines(text, range = "", { maxLines = 400, maxChars = 30_000 } = {}) {
  const all = String(text ?? "").split("\n");
  const m = /^\s*(\d+)?\s*(?:-\s*(\d+)?)?\s*$/.exec(String(range || ""));
  let from = Math.max(1, Number(m?.[1]) || 1);
  let to = Number(m?.[2]) || (m?.[1] && !String(range).includes("-") ? from + maxLines - 1 : all.length);
  from = Math.min(from, Math.max(1, all.length));
  to = Math.min(Math.max(to, from), all.length, from + maxLines - 1);
  const width = String(to).length;
  let out = "", last = from - 1;
  for (let i = from; i <= to; i++) {
    const line = `${String(i).padStart(width)}  ${all[i - 1]}\n`;
    if (out.length + line.length > maxChars) break;
    out += line; last = i;
  }
  return { text: out.replace(/\n$/, ""), from, to: last, total: all.length, more: last < all.length };
}

/** "*.js", "src/**" + "/*.ts", "docs/" → a test for a path. A pattern without a slash is matched against the file name. */
export function pathGlob(glob) {
  const g = String(glob || "").trim();
  if (!g) return () => true;
  const body = g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*");
  const re = new RegExp(`^${body}${g.endsWith("/") ? ".*" : ""}$`);
  return g.includes("/") ? (p) => re.test(p) : (p) => re.test(p.split("/").pop());
}

/**
 * Search the project's text. files: { path: text }. → { matches: [{ path, line, text }], files, truncated, literal }
 * A pattern that isn't a valid regular expression is searched as plain text.
 */
export function grepFiles(files, { pattern = "", path = "", glob = "", ignoreCase = false, max = 80, skip = () => false } = {}) {
  let re, literal = false;
  try { re = new RegExp(pattern, ignoreCase ? "i" : ""); } catch { literal = true; re = new RegExp(String(pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ignoreCase ? "i" : ""); }
  const base = cleanPath(path), inGlob = pathGlob(glob);
  const whole = new RegExp(re.source, `${re.flags}m`); // ^ and $ mean a line's start and end there, as they do per line below
  const matches = [], hit = new Set();
  let truncated = false;
  for (const [p, text] of Object.entries(files || {})) {
    if (typeof text !== "string" || (base && p !== base && !p.startsWith(`${base}/`)) || !inGlob(p) || skip(p, text)) continue;
    if (!pattern || !whole.test(text)) continue; // one pass over the whole file before splitting it
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!re.test(lines[i])) continue;
      if (matches.length >= max) { truncated = true; break; }
      matches.push({ path: p, line: i + 1, text: lines[i].trim().slice(0, 240) });
      hit.add(p);
    }
    if (truncated) break;
  }
  return { matches, files: hit.size, truncated, literal };
}

const SYMBOLS = [
  [/\.(m?[jt]sx?|cjs)$/i, [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/, /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/, /^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/, /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/]],
  [/\.py$/i, [/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, /^\s*class\s+([A-Za-z_]\w*)/]],
  [/\.(go)$/i, [/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/, /^type\s+([A-Za-z_]\w*)/]],
  [/\.(rs)$/i, [/^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/, /^\s*(?:pub\s+)?(?:struct|enum|trait|impl)\s+([A-Za-z_]\w*)/]],
  [/\.(java|kt|cs|swift|php)$/i, [/^\s*(?:public|private|protected|internal|static|final|abstract|open|override|\s)*(?:class|interface|enum|struct|fun|func|function)\s+([A-Za-z_]\w*)/]],
  [/\.(css|scss|less)$/i, [/^([^\s@/{}][^{}]*?)\s*\{/, /^(@(?:media|keyframes|font-face|supports)[^{]*)\{/]],
  [/\.(html?|vue|svelte)$/i, [/<(?:[a-z][\w-]*)\b[^>]*\bid="([^"]+)"/i, /<(h[1-3])\b/i, /<(script|style|template)\b/i]],
  [/\.(md|mdx)$/i, [/^(#{1,4}\s+.+)$/]],
];
/** A quick outline of a source file — functions, classes, exports, selectors, headings — with line numbers. */
export function symbolsOf(text, path = "", { max = 200 } = {}) {
  const rules = SYMBOLS.find(([ext]) => ext.test(path))?.[1] || SYMBOLS[0][1];
  const out = [];
  const lines = String(text ?? "").split("\n");
  for (let i = 0; i < lines.length && out.length < max; i++) {
    if (lines[i].length > 400) continue; // minified
    for (const re of rules) { const m = re.exec(lines[i]); if (m) { out.push({ line: i + 1, name: m[1].trim().slice(0, 80), text: lines[i].trim().slice(0, 120) }); break; } }
  }
  return out;
}

/** .gitignore lines → a test for a path ("node_modules/", "*.log", "/dist", "!keep.txt"). */
export function ignoreMatcher(text) {
  const rules = String(text || "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
    const neg = l.startsWith("!");
    let g = neg ? l.slice(1) : l;
    const dirOnly = g.endsWith("/");
    g = g.replace(/\/+$/, "");
    const anchored = g.startsWith("/") || g.includes("/");
    g = g.replace(/^\/+/, "");
    const body = g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*");
    return { neg, dirOnly, re: new RegExp(anchored ? `^${body}(?:/|$)` : `(?:^|/)${body}(?:/|$)`) };
  });
  /** isDir: the path is a folder. */
  return (p, isDir = false) => {
    let ignored = false;
    for (const r of rules) {
      if (!r.re.test(p)) continue;
      // A folder-only rule matches a file only when the match is one of its parent folders.
      if (r.dirOnly && !isDir && r.re.exec(p)[0].replace(/\/$/, "").length === p.length) continue;
      ignored = !r.neg;
    }
    return ignored;
  };
}

// ---------------- replies: files, edits, plans (shared by Fizz DEV and the cloud runner) ----------------
const FILE_TAG_RE = /<fizz-file path="([^"]+)">\n?([\s\S]*?)(<\/fizz-file>|$)/g;
const EDIT_TAG_RE = /<fizz-edit path="([^"]+)">\n?([\s\S]*?)(<\/fizz-edit>|$)/g;
const HUNK_TAG_RE = /<{5,7} SEARCH\n([\s\S]*?)\n?={5,7}\n([\s\S]*?)\n?>{5,7} REPLACE/g;
const PLAN_TAG_RE = /<fizz-plan>([\s\S]*?)(<\/fizz-plan>|$)/g;
const PATH_TOKEN_RE = /([A-Za-z0-9_][\w.\/-]*\.[A-Za-z0-9]{1,10})/;
export const validPath = (p) => Boolean(p) && p.length < 300 && !p.split("/").some((s) => !s || s === "." || s === "..");

/** ```lang fences labelled with a file name, treated as files (models often answer that way). */
export function fencedFiles(text) {
  const lines = text.split("\n");
  const files = [];
  const keep = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*```([^`]*)$/.exec(lines[i]);
    if (!m) { keep.push(lines[i]); continue; }
    let name = (m[1].match(/[:\s]([\w.\/-]+\.[A-Za-z0-9]{1,10})\s*$/) || m[1].match(/^([\w.\/-]+\.[A-Za-z0-9]{1,10})$/) || [])[1];
    let labelIdx = -1;
    if (!name) {
      for (let k = keep.length - 1; k >= 0 && k >= keep.length - 2; k--) {
        const prev = keep[k].trim();
        if (!prev) continue;
        const t = prev.length < 120 && /(`|\*\*|^#+\s|file|^[\w.\/-]+\.[A-Za-z0-9]{1,10}:?$)/i.test(prev) && PATH_TOKEN_RE.exec(prev.replace(/[`*#]/g, " "));
        if (t && !/^https?:/.test(t[1])) { name = t[1]; labelIdx = k; }
        break;
      }
    }
    let j = i + 1;
    const body = [];
    while (j < lines.length && !/^\s*```\s*$/.test(lines[j])) body.push(lines[j++]);
    const closed = j < lines.length;
    if (name && validPath(name.replace(/^\.?\/+/, ""))) {
      if (labelIdx >= 0 && /^\W*[\w.\/-]+\W*:?\s*$/.test(keep[labelIdx].trim())) keep.splice(labelIdx, 1);
      files.push({ path: name.replace(/^\.?\/+/, ""), content: body.join("\n"), closed });
    } else keep.push(lines[i], ...body, ...(closed ? [lines[j]] : []));
    i = j;
  }
  return { files, prose: keep.join("\n") };
}

/** A reply → { prose, files, edits, tools, plan, push }. `known` is the set of tool types to read. */
export function parseReply(text, { fences = false, known = TOOL_TYPES } = {}) {
  let files = [];
  const edits = [];
  let prose = String(text || "").replace(FILE_TAG_RE, (_m, path, body, close) => {
    files.push({ path: path.replace(/^\.?\/+/, "").trim(), content: body.replace(/\n$/, ""), closed: Boolean(close) });
    return "";
  });
  prose = prose.replace(EDIT_TAG_RE, (_m, path, body, close) => {
    const hunks = [...body.matchAll(HUNK_TAG_RE)].map((h) => ({ search: h[1], replace: h[2] }));
    edits.push({ path: path.replace(/^\.?\/+/, "").trim(), hunks, closed: Boolean(close) });
    return "";
  });
  const plans = [];
  prose = prose.replace(PLAN_TAG_RE, (_m, body) => {
    const items = body.split("\n").map((l) => /^\s*[-*]\s*\[( |x|X)\]\s*(.+)$/.exec(l)).filter(Boolean).map((m) => ({ done: m[1] !== " ", text: m[2].trim().slice(0, 160) }));
    if (items.length) plans.push(items.slice(0, 14));
    return "";
  });
  const d = splitDone(prose);
  const t = parseTools(d.text, known);
  prose = t.prose;
  if (fences && !files.length && !edits.length) ({ files, prose } = fencedFiles(prose));
  const push = t.tools.find((x) => x.type === "push");
  return { prose: prose.replace(/\n{3,}/g, "\n\n").trim(), files, edits, tools: t.tools, push: push ? { message: (push.attrs.message || "").slice(0, 200) } : null, plan: plans.at(-1) || null, done: d.done };
}

/** Applies SEARCH/REPLACE hunks; tolerates trailing-space and indentation differences when the match is unique. */
export function applyHunks(text, hunks) {
  if (!hunks.length) return { error: "No SEARCH/REPLACE blocks were found in the edit." };
  let out = text;
  for (const [i, h] of hunks.entries()) {
    const at = out.indexOf(h.search);
    if (h.search && at !== -1 && out.indexOf(h.search, at + 1) === -1) { out = out.slice(0, at) + h.replace + out.slice(at + h.search.length); continue; }
    if (!h.search.trim()) { out = out + (out.endsWith("\n") ? "" : "\n") + h.replace; continue; }
    if (at !== -1) return { error: `Block ${i + 1}: the SEARCH text appears more than once. Include more surrounding lines.` };
    const norm = (l) => l.trim();
    const lines = out.split("\n"), want = h.search.split("\n").map(norm);
    const hits = [];
    for (let k = 0; k + want.length <= lines.length; k++) if (want.every((w, j) => norm(lines[k + j]) === w)) hits.push(k);
    if (hits.length !== 1) return { error: `Block ${i + 1}: the SEARCH text wasn't found in the file${hits.length > 1 ? " (it matches more than once)" : ""}.` };
    lines.splice(hits[0], want.length, ...h.replace.split("\n"));
    out = lines.join("\n");
  }
  return { text: out };
}
