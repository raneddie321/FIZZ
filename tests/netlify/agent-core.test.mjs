// The shared agent core (netlify/lib/agent-core.mjs): tool tags, mode detection, permissions, the loop's next step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as core from "../../netlify/lib/agent-core.mjs";
const { parseTools, detectMode, decidePermission: decide, splitCommand, readOnlyCommand, ruleMatches, normalizeRules, nextStep, narratesWork } = core;

// ---------- the browser copy is generated from the same source ----------
const gen = readFileSync(new URL("../../static-site/assets/agent-core.js", import.meta.url), "utf8");
const win = { FIZZ: {} };
new Function("window", gen)(win);
assert.deepEqual(Object.keys(win.FIZZ.agentCore).sort(), Object.keys(core).sort(), "run `node scripts/build-agent-core.mjs` after editing agent-core.mjs");
assert.equal(win.FIZZ.agentCore.decidePermission({ kind: "run", target: "rm -rf /", rules: { deny: ["run:rm -rf *"] } }).decision, "deny", "the browser copy behaves the same");

// ---------- tool tags ----------
let p = parseTools('Hi <fizz-run>npm test</fizz-run> and <fizz-browser action="open" url="https://a.b/?x=1&amp;y=2"/> <fizz-unknown>x</fizz-unknown> <fizz-run>still strea');
assert.deepEqual(p.tools.map((t) => t.type), ["run", "browser"]);
assert.equal(p.tools[0].body, "npm test");
assert.equal(p.tools[1].attrs.url, "https://a.b/?x=1&y=2", "attribute entities are decoded");
assert.ok(p.prose.includes("<fizz-unknown>") && !p.prose.includes("still strea"), "unknown tags stay, an unclosed tag is hidden");

// ---------- what a message wants ----------
assert.equal(detectMode("למה אני מחובר מהconnectors?"), "ask");
assert.equal(detectMode("תבנה לי משחק נחש"), "build");
assert.equal(detectMode("make a plan for the shop"), "plan");
assert.equal(detectMode("send an email to Dana"), "do");
assert.equal(detectMode("can you build a landing page?"), "build");
assert.equal(detectMode("the header", { hasFiles: true }), "build");
assert.equal(detectMode("the header"), "ask");

// ---------- commands ----------
assert.deepEqual(splitCommand('FOO=1 sudo rm -rf /tmp/x && echo "a;b" | grep a; npm test $(cat x)'), ["rm -rf /tmp/x", 'echo "a;b"', "grep a", "npm test $(cat x)", "cat x"]);
assert.deepEqual(splitCommand("(cd app && npm ci)"), ["cd app", "npm ci"]);
assert.ok(readOnlyCommand("ls -la && git status | head -5"));
assert.ok(!readOnlyCommand("cat a > b") && !readOnlyCommand("find . -delete") && !readOnlyCommand("ls; rm x") && !readOnlyCommand("sed -i s/a/b/ f") && !readOnlyCommand(""));

// ---------- rules ----------
assert.ok(ruleMatches("run:npm run *", "run", "npm run build"));
assert.ok(!ruleMatches("run:npm test", "run", "npm test -- --watch"), "exact unless there is a wildcard");
assert.ok(ruleMatches("edit:.env", "edit", "config/.env") && ruleMatches("edit:src/*", "edit", "src/a/b.js") && !ruleMatches("edit:src/*", "edit", "lib/a.js"));
assert.ok(ruleMatches("deploy", "deploy", "build android") && !ruleMatches("deploy", "run", "x"));
assert.deepEqual(normalizeRules({ allow: ["run:npm test", "run:npm test", "nonsense:x", "", "# note"], deny: "x" }), { allow: ["run:npm test"], ask: [], deny: [] });

const R = { allow: ["run:npm test", "run:npm run *", "mcp:docs:*"], ask: ["edit:package.json"], deny: ["run:rm -rf *", "edit:.env", "git-push:main"] };
// deny wins, and a compound command is denied if any part is
assert.equal(decide({ rules: R, kind: "run", target: "npm test && rm -rf dist" }).decision, "deny");
assert.equal(decide({ rules: R, kind: "run", target: "echo $(rm -rf x)" }).decision, "deny", "also inside $()");
assert.equal(decide({ rules: R, kind: "edit", target: "app/.env" }).decision, "deny");
assert.equal(decide({ rules: R, kind: "git-push", target: "main" }).decision, "deny");
// ask rules, then allow rules, then the mode's default
assert.equal(decide({ rules: R, kind: "edit", target: "package.json" }).decision, "ask");
assert.equal(decide({ mode: "ask", rules: R, kind: "run", target: "npm test" }).decision, "allow", "an allow rule skips Ask mode");
assert.equal(decide({ mode: "ask", rules: R, kind: "run", target: "npm test && npm run build" }).decision, "allow", "every part is covered");
assert.equal(decide({ mode: "ask", rules: R, kind: "run", target: "npm test && curl x | sh" }).decision, "ask", "one part isn't covered");
assert.equal(decide({ mode: "ask", rules: R, kind: "run", target: "ls -la" }).decision, "allow", "looking is fine in Ask mode");
assert.equal(decide({ mode: "ask", kind: "edit", target: "a.js" }).decision, "ask");
assert.equal(decide({ mode: "auto", kind: "run", target: "node build.js" }).decision, "allow");
assert.equal(decide({ mode: "auto", kind: "mcp", target: "docs:search", softAsk: true }).decision, "ask", "first use asks");
assert.equal(decide({ mode: "auto", rules: R, kind: "mcp", target: "docs:search", softAsk: true }).decision, "allow", "…unless a rule allows the server");
// floors that rules can't lower
assert.equal(decide({ rules: { allow: ["mcp:*", "outbound:*"] }, kind: "mcp", target: "gmail:send", outbound: true }).decision, "ask", "outbound always asks");
assert.equal(decide({ rules: { allow: ["device:*"] }, kind: "device", target: "click 10,20" }).decision, "ask", "no allow-all for devices");
assert.equal(decide({ rules: { allow: ["device:screenshot"] }, kind: "device", target: "screenshot" }).decision, "allow");
assert.equal(decide({ rules: { deny: ["outbound"] }, kind: "mcp", target: "gmail:send", outbound: true }).decision, "deny", "outbound can be denied outright");
// a project's rules: deny and ask always count, allow only once trusted
const proj = { allow: ["run:*"], deny: ["edit:secrets/*"] };
assert.equal(decide({ mode: "ask", project: proj, kind: "run", target: "node x.js" }).decision, "ask", "an untrusted project can't grant itself commands");
assert.equal(decide({ mode: "ask", project: proj, projectTrusted: true, kind: "run", target: "node x.js" }).decision, "allow");
assert.equal(decide({ project: proj, kind: "edit", target: "secrets/key.txt" }).decision, "deny");
// read-only and plan
for (const mode of ["read-only", "plan"]) {
  assert.equal(decide({ mode, rules: { allow: ["run:*", "edit:*"] }, kind: "edit", target: "a.js" }).decision, "deny", `${mode}: rules can't unlock edits`);
  assert.equal(decide({ mode, kind: "run", target: "npm install" }).decision, "deny");
  assert.equal(decide({ mode, kind: "run", target: "grep -rn TODO . | head" }).decision, "allow", `${mode}: looking is allowed`);
  assert.equal(decide({ mode, kind: "network", target: "search react" }).decision, "allow");
  assert.equal(decide({ mode, kind: "browser", target: "read", readOnly: true }).decision, "allow");
  assert.equal(decide({ mode, kind: "browser", target: "click 4" }).decision, "deny");
  assert.equal(decide({ mode, kind: "mcp", target: "gmail:send", outbound: true }).decision, "deny");
}
assert.equal(decide({ mode: "plan", planApproved: true, kind: "edit", target: "a.js" }).decision, "allow", "an approved plan builds");
assert.equal(decide({ mode: "plan", planApproved: true, kind: "mcp", target: "gmail:send", outbound: true }).decision, "ask", "…but outbound still asks");
assert.match(decide({ mode: "read-only", kind: "edit", target: "a.js" }).message, /Read-only mode/);

// ---------- the loop's next step (same decisions as before the extraction) ----------
const T = () => ({ continues: 0, emptyBuildRetries: 0 });
assert.deepEqual(nextStep({ asked: true }), { action: "finish", why: "question", cut: false, narrationFailed: false });
assert.equal(nextStep({ waiting: true }).why, "approval");
assert.equal(nextStep({ stopped: true }).why, "stopped");
// Never stop early: a build reply that did nothing, announced its next step, or left tasks open is nudged (3× max).
let n = nextStep({ mode: "build", turn: T() });
assert.ok(n.action === "nudge" && n.why === "nothing" && !n.last, "a build reply with no file and no tool call is nudged");
assert.equal(nextStep({ mode: "ask", turn: T() }).action, "check", "Ask mode answers once");
assert.equal(nextStep({ mode: "plan", turn: T() }).action, "check", "Plan mode answers once");
assert.equal(nextStep({ mode: "build", turn: { nudges: 2 } }).last, true, "the third reminder says it's the last");
n = nextStep({ mode: "build", turn: { nudges: 3 } });
assert.ok(n.action === "finish" && n.why === "blocked" && n.reason === "nothing" && n.narrationFailed, "after 3 reminders it stops and says why");
assert.equal(nextStep({ mode: "build", turn: { emptyBuildRetries: 3 } }).why, "blocked", "older checkpoints still count");
assert.equal(nextStep({ mode: "build", hasArtifacts: true, turn: T() }).action, "check", "wrote files, said nothing more: check");
n = nextStep({ mode: "build", hasArtifacts: true, announced: true, turn: T() });
assert.ok(n.action === "nudge" && n.why === "announced", "wrote a file but ended with 'Now I'll…': continue");
n = nextStep({ mode: "build", hasArtifacts: true, openPlan: 2, turn: T() });
assert.ok(n.action === "nudge" && n.why === "plan", "tasks still open: continue");
assert.equal(nextStep({ mode: "build", hasArtifacts: true, openPlan: 2, done: true, turn: T() }).action, "check", "<fizz-done> ends it (after the checks)");
assert.equal(nextStep({ mode: "build", done: true, turn: T() }).action, "check", "done with nothing to do: check");
assert.equal(nextStep({ mode: "build", hasArtifacts: true, done: true, results: 1, turn: T() }).action, "check", "done, and the command it ran passed");
assert.equal(nextStep({ mode: "build", hasArtifacts: true, done: true, results: 1, failed: 1, turn: T() }).action, "continue", "done, but a command failed: it sees the failure first");
assert.equal(nextStep({ mode: "do", turn: T() }).action, "check", "Do mode isn't told to write files");
assert.equal(nextStep({ mode: "do", announced: true, turn: T() }).why, "announced", "but announcing a step in Do mode is nudged");
assert.equal(nextStep({ mode: "build", hasArtifacts: true, results: 2, turn: T() }).action, "continue");
assert.equal(nextStep({ mode: "build", hasArtifacts: true, editErrors: 1, turn: T() }).action, "continue");
n = nextStep({ mode: "build", hasArtifacts: true, cutOff: true, turn: T() });
assert.ok(n.action === "continue" && n.cut, "a cut-off reply continues");
n = nextStep({ mode: "build", hasArtifacts: true, cutOff: true, turn: { continues: 4 } });
assert.ok(n.action === "finish" && n.why === "limit" && n.cut);
n = nextStep({ mode: "build", hasArtifacts: true, results: 1, step: 40, maxSteps: 40, turn: T() });
assert.ok(n.action === "finish" && n.why === "limit" && !n.cut, "the step budget pauses (Keep going)");
assert.equal(nextStep({ mode: "build", step: 40, maxSteps: 40, turn: T() }).why, "limit", "no reminders past the budget");
assert.equal(nextStep({}).action, "nudge", "the default budget is 40 steps");
assert.ok(narratesWork("I'll create index.html now") && !narratesWork("Here is the answer."));

// "Announced but not done"
const { announcesWork, splitDone, nudgeText, CONTINUE_TAIL, providerRetry, retryAfterMs, isQuotaError, switchNote } = core;
for (const t of ["Now I'll create the document.", "I've set up the page. Next, I will add the styles.", "Let me run the tests now.", "Here is the updated file:", "I'm going to write the game loop in js/game.js.", "The plan is ready. Let's build the header.", "עכשיו אצור את הקובץ index.html.", "הדף מוכן. אני אוסיף עכשיו את העיצוב."]) assert.ok(announcesWork(t), t);
for (const t of ["", "The page is ready: open the preview to try it.", "I created index.html and checked it in the preview.", "Done. Let me know if you'd like a dark mode.", "Should I also add a contact form?", "If you want, I'll add more levels later?", "האתר מוכן ועובד.", "Everything works.\n```js\n// I'll run this later\n```"]) assert.ok(!announcesWork(t), t || "(empty)");
let d = splitDone("<fizz-plan>\n- [x] a\n</fizz-plan>\n<fizz-done>Built the page and checked it.</fizz-done>");
assert.ok(d.done && d.done.summary === "Built the page and checked it." && !d.text.includes("fizz-done") && d.text.includes("Built the page"), "the summary stays as text");
assert.equal(splitDone("no tag").done, null);
assert.ok(splitDone("All set <fizz-done/>").done, "self-closing works too");
p = core.parseReply("Wrote it.\n<fizz-file path=\"a.txt\">\nA\n</fizz-file>\n<fizz-done>Wrote a.txt.</fizz-done>");
assert.ok(p.done && p.prose.includes("Wrote a.txt.") && !p.prose.includes("<fizz-done"), "parseReply returns done and keeps the summary as prose");
assert.match(nudgeText("plan", { open: ["Add styles", "Check on phone"] }), /2 open items: 1\) Add styles 2\) Check on phone/);
assert.match(nudgeText("announced"), /didn't do it[\s\S]*<fizz-done>/);
assert.match(nudgeText("nothing", { last: true }), /last automatic reminder/);
assert.match(nudgeText("nothing", { mode: "do" }), /browser/);
assert.match(CONTINUE_TAIL, /<fizz-done>/);

// Errors never end a run: back off, honour Retry-After, switch models on quota
assert.deepEqual(providerRetry({ status: 429, attempt: 0 }), { action: "retry", why: "busy", waitMs: 1000 });
assert.equal(providerRetry({ status: 503, attempt: 1 }).waitMs, 3000);
assert.equal(providerRetry({ status: 502, attempt: 2 }).waitMs, 9000);
assert.equal(providerRetry({ status: 429, attempt: 3 }).action, "switch", "still busy after 3 tries: next model");
assert.equal(providerRetry({ status: 429, retryAfter: "5", attempt: 0 }).waitMs, 5000, "Retry-After wins when it's longer");
assert.equal(providerRetry({ status: 429, retryAfter: "600", attempt: 0 }).action, "switch", "a long Retry-After: switch instead of waiting");
assert.equal(providerRetry({ status: 429, message: "Rate limit exceeded: free-models-per-day" }).action, "switch", "a daily limit switches at once");
assert.equal(providerRetry({ status: 429, message: '{"error":{"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded for metric generate_content_free_tier_requests"}}' }).why, "quota");
assert.equal(providerRetry({ status: 402 }).action, "switch");
assert.equal(providerRetry({ status: 404, message: "No endpoints found for x/y" }).why, "model");
assert.equal(providerRetry({ status: 401, message: "Invalid API key" }).action, "fail", "a bad key is not retried");
assert.equal(providerRetry({ status: 400, message: "Invalid request" }).action, "fail");
assert.equal(providerRetry({ message: "fetch failed" }).action, "retry", "a dropped connection is retried");
assert.equal(providerRetry({ message: "The AI service is overloaded" }).action, "retry");
assert.equal(retryAfterMs("2"), 2000);
assert.equal(retryAfterMs(new Date(Date.now() + 4000).toUTCString(), Date.now()) > 2000, true, "an HTTP date works");
assert.equal(retryAfterMs(null), 0);
assert.ok(isQuotaError("You exceeded your current quota") && !isQuotaError("Service unavailable"));
assert.equal(switchNote("moonshotai/kimi-k2", "z-ai/glm-4.6", "busy"), "Switched to GLM 4.6 — Kimi K2 is busy");
assert.match(switchNote("a/b", "c/d", "quota"), /reached its limit/);

// ---------- long conversations ----------
const { contextSize, isContextOverflow, compactPlan, shrinkMessages, summaryTranscript, messagesTokens, estimateTokens, SUMMARY_SYSTEM } = core;
assert.equal(contextSize("gemini-3.8-flash"), 1_000_000);
assert.equal(contextSize("z-ai/glm-4.6"), 200_000);
assert.equal(contextSize("mixtral-8x7b-32768"), 32768, "a size in the model's name is used");
assert.equal(contextSize("moonshot-v1-128k"), 128_000);
assert.equal(contextSize("some-new-model"), 128_000, "unknown: a safe default");
assert.equal(contextSize("gemini-3.8-flash", 50_000), 50_000, "the user's setting wins");
assert.equal(contextSize("llama-3.3-70b-versatile"), 128_000, "70b is not a context size");
assert.ok(isContextOverflow({ status: 400, message: "This model's maximum context length is 8192 tokens. However, your messages resulted in 9000 tokens." }));
assert.ok(isContextOverflow({ status: 400, message: "prompt is too long: 210000 tokens > 200000 maximum" }));
assert.ok(isContextOverflow({ status: 413, message: "Request too large for model `llama-3.3-70b` … tokens per minute" }));
assert.ok(!isContextOverflow({ status: 429, message: "Rate limit: token limit reached" }), "a rate limit is not an overflow");
assert.ok(!isContextOverflow({ status: 400, message: "Invalid API key" }) && !isContextOverflow({ status: 401, message: "context length" }));
// what to summarise, what to keep
const chatOf = (k) => [...Array(k)].map((_, i) => ({ role: i % 2 ? "assistant" : "user", content: `message ${i} ` + "x".repeat(400) }));
assert.equal(compactPlan(chatOf(6)), null, "a short chat is left alone");
let plan = compactPlan(chatOf(13));
assert.ok(plan.kept.length >= 6 && plan.kept[0].role === "assistant" && plan.older.length + plan.kept.length === 13, "the kept part starts at a reply, so roles alternate after the summary");
assert.equal(plan.olderTokens, messagesTokens(plan.older));
// a reply stays with the tool results that follow it
const loop = [{ role: "user", content: "build" }, { role: "assistant", content: "a1" }, { role: "user", auto: true, content: "results 1" }, { role: "assistant", content: "a2" }, { role: "user", auto: true, content: "results 2" }, { role: "assistant", content: "a3" }, { role: "user", auto: true, content: "results 3" }, { role: "assistant", content: "a4" }, { role: "user", auto: true, content: "results 4" }, { role: "assistant", content: "a5" }, { role: "user", auto: true, content: "results 5" }];
plan = compactPlan(loop);
assert.ok(plan.kept[0].role === "assistant" && plan.kept.at(-1).content === "results 5" && plan.older[0].content === "build");
// the transcript for the summariser fits, and keeps the start and the end
const tr = summaryTranscript([{ role: "user", content: "GOAL-MARK make a shop" }, ...chatOf(60), { role: "assistant", content: "END-MARK done" }], { maxChars: 9000, files: ["index.html", "index.html", "app.js"] });
assert.ok(tr.length < 9400 && tr.includes("GOAL-MARK") && tr.includes("END-MARK") && tr.includes("FILES CHANGED IN THESE MESSAGES: index.html, app.js"));
assert.ok(summaryTranscript([{ role: "user", summary: true, content: "old summary" }]).startsWith("EARLIER SUMMARY:"), "an earlier summary is carried forward");
assert.ok(/GOAL[\s\S]*DECISIONS[\s\S]*FILES[\s\S]*OPEN[\s\S]*NEXT/.test(SUMMARY_SYSTEM));
// the last resort
let sh = shrinkMessages([{ role: "user", content: "a".repeat(20_000) }, { role: "assistant", content: "b".repeat(20_000) }, { role: "user", content: "c".repeat(20_000) }]);
assert.ok(sh.changed && sh.messages[0].content.length < 4200 && sh.messages[2].content.length === 20_000, "long old messages are shortened, the latest are not");
assert.ok(sh.messages[0].content.startsWith("aaa") && sh.messages[0].content.endsWith("aaa") && sh.messages[0].content.includes("shortened"));
sh = shrinkMessages(chatOf(12));
assert.ok(sh.changed && sh.messages.length <= 5 && sh.messages[0].summary && sh.messages[1].role === "assistant", "nothing long to shorten: only the last few stay, with a note");
assert.equal(shrinkMessages(chatOf(2)).changed, false, "nothing left to drop");
assert.equal(estimateTokens("x".repeat(3600)), 1000);

// ---------- looking around a project ----------
const { treeText, readLines, grepFiles, symbolsOf, pathGlob, ignoreMatcher, isBigProject } = core;
assert.ok(!isBigProject({ files: 12, chars: 40_000 }) && isBigProject({ files: 81, chars: 10 }) && isBigProject({ files: 3, chars: 130_000 }));
const E = [{ path: "index.html", size: 900 }, { path: "src/app.js", size: 12_000 }, { path: "src/ui/a.js", size: 300 }, { path: "src/ui/deep/b.js", size: 50 }, { path: "README.md", size: 2000 }];
let tree = treeText(E, { depth: 2 });
assert.ok(tree.startsWith("./ — 5 files") && tree.includes("src/\n  ui/ (2 files, 350 B)\n  app.js  12 kB") && tree.includes("index.html  900 B"), tree);
assert.ok(treeText(E, { path: "src/ui" }).includes("deep/\n  b.js  50 B") && treeText(E, { path: "./src/ui/" }).startsWith("src/ui/ — 2 files"));
assert.match(treeText(E, { path: "nope" }), /Nothing at nope/);
assert.match(treeText([...Array(500)].map((_, i) => ({ path: `f${i}.txt`, size: 1 })), { max: 50 }), /more not shown/);
assert.deepEqual(readLines("a\nb\nc\nd\ne", "2-4"), { text: "2  b\n3  c\n4  d", from: 2, to: 4, total: 5, more: true });
assert.equal(readLines("a\nb", "9").text, "2  b", "past the end: the last line, not an error");
assert.equal(readLines([...Array(1000)].map((_, i) => `l${i + 1}`).join("\n"), "").to, 400, "at most 400 lines at a time");
assert.equal(readLines("x".repeat(50_000) + "\nshort", "", { maxChars: 1000 }).text, "", "a line too long for the limit isn't cut in the middle");
const G = { "a.js": "let x = 1;\nfoo(x)", "src/b.css": ".foo{}", ".env": "KEY=foo", "img.png": "\u0000blob:{}" };
let g = grepFiles(G, { pattern: "foo", skip: (p, t) => p === ".env" || t.startsWith("\u0000") });
assert.deepEqual(g.matches, [{ path: "a.js", line: 2, text: "foo(x)" }, { path: "src/b.css", line: 1, text: ".foo{}" }]);
assert.equal(grepFiles(G, { pattern: "FOO", ignoreCase: true, glob: "*.css" }).matches.length, 1);
assert.equal(grepFiles(G, { pattern: "foo", path: "src" }).matches[0].path, "src/b.css");
g = grepFiles({ "a.js": "call(x" }, { pattern: "call(" });
assert.ok(g.literal && g.matches.length === 1, "not a valid regular expression: searched as plain text");
assert.ok(grepFiles({ "a.txt": "x\n".repeat(500) }, { pattern: "x", max: 10 }).truncated);
assert.equal(grepFiles({ "a.js": "one\n// MARK-7\n// MARK-77\n" }, { pattern: "MARK-7$" }).matches[0].line, 2, "$ is the end of a line, not of the file");
assert.deepEqual(symbolsOf("export function a(){}\nconst b = () => 1;\nclass C {}\n  let q = 5;\nexport const VERSION = 2;", "x.js").map((x) => `${x.line}:${x.name}`), ["1:a", "2:b", "3:C", "5:VERSION"]);
assert.deepEqual(symbolsOf("def run():\n  pass\nclass App:\n  def go(self): pass", "x.py").map((x) => x.name), ["run", "App", "go"]);
assert.deepEqual(symbolsOf("# Title\ntext\n## Part", "README.md").map((x) => x.name), ["# Title", "## Part"]);
assert.ok(pathGlob("*.js")("a/b.js") && !pathGlob("*.js")("a/b.ts") && pathGlob("src/**/*.ts")("src/x/y.ts") && pathGlob("src/**/*.ts")("src/y.ts") && pathGlob("docs/")("docs/a.md") && pathGlob("")("anything"));
const ig = ignoreMatcher("node_modules/\n*.log\n/dist\n!keep.log\nbuild/\n# comment\n");
assert.ok(ig("node_modules/x/y.js") && ig("a/node_modules/z.js") && ig("app.log") && !ig("keep.log") && ig("dist/a.js") && !ig("src/dist/a.js") && ig("build/x") && !ig("builder.js") && ig("node_modules", true) && !ig("src/app.js"));

console.log("Agent core tests passed");
