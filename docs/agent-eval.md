# Fizz DEV agent evaluation

How we measure whether Fizz DEV finishes tasks on its own, on mid-tier models (GLM, Kimi, Gemini Flash),
without the user typing "continue". Target: **≥ 90 % of tasks finished on their own, zero silent stops.**

## The 15 tasks

| # | Task | What "done" means | Failure seen with mid-tier models |
|---|---|---|---|
| 1 | Landing page | index.html + css/style.css, looks right on phone and desktop | — (control) |
| 2 | Snake game | index.html + js/game.js, playable | Writes the page, then "Now I'll write the game loop…" and stops |
| 3 | Fix a bug in an existing repo | the failing behaviour is fixed, nothing else changed | — (control: search, then edit) |
| 4 | Add a feature to an existing repo | 3 new modules wired in | Does task 1 of 3, then stops with the list still open |
| 5 | Document (report page) | report.html renders | Provider busy (503) on the first call |
| 6 | Multi-file app (ES modules) | index.html + js/main.js + js/store.js | Reply cut off in the middle of a file |
| 7 | Portfolio | index.html with real sections | First reply only talks ("Sure! I can build…") |
| 8 | Dashboard with a chart | index.html + js/chart.js | The stream breaks off mid-reply |
| 9 | Quiz app | index.html + js/quiz.js | The model hit its daily free-tier limit |
| 10 | Blog (Hebrew request) | index.html + js/posts.js | Announces the next step in Hebrew and stops |
| 11 | Calculator | index.html + js/calc.js | — (control) |
| 12 | Weather widget | index.html using a real API | — (control: searches the docs first) |
| 13 | Kanban board | 3 files | Stops after each file with tasks still open |
| 14 | Invoice page | invoice.html | 429 three times in a row (with Retry-After) |
| 15 | Chat UI component | index.html + js/chat.js | Ends on "Here is the chat script:" with no file |

## 1. Scripted replay (automatic, runs anywhere)

`node scripts/agent-eval.mjs` runs every task through the **real** cloud runner and the **real** Fizz AI proxy, with a
scripted model behind the proxy that behaves the way mid-tier models did in real runs (column 4 above). It compares
the code before this change (`BASE`, default `5381c13`) with the current files.

**What it measures:** whether the loop keeps going, retries, switches models and stops only when the task is done.
**What it doesn't:** the scripted model always does the step once it's reminded; a real model can still refuse,
write broken code or misunderstand the task. The real-model run below measures that.

Result on 2026-12-01:

| # | Task (scripted behaviour) | Before (5381c13) | After |
|---|---|---|---|
| 1 | Landing page | ✅ finished · 1 step · 0.1s | ✅ finished · 1 step · 0.1s |
| 2 | Snake game | ❌ stopped silently · 1 step · 0.1s | ✅ finished · 2 steps · 0.1s |
| 3 | Fix a bug (existing repo) | ✅ finished · 2 steps · 0.1s | ✅ finished · 2 steps · 0.1s |
| 4 | Add a feature (existing repo) | ❌ stopped silently · 1 step · 0.1s | ✅ finished · 3 steps · 0.1s |
| 5 | Document (report page) | ✅ finished · 1 step · 1.0s | ✅ finished · 1 step · 1.1s |
| 6 | Multi-file app (modules) | ✅ finished · 2 steps · 0.1s | ✅ finished · 2 steps · 0.1s |
| 7 | Portfolio (talks first) | ✅ finished · 2 steps · 0.1s | ✅ finished · 2 steps · 0.1s |
| 8 | Dashboard (stream breaks) | ❌ error · 1 step · 0.1s · “Provider disconnected” | ✅ finished · 1 step · 1.1s |
| 9 | Quiz app (daily limit) | ✅ finished · 1 step · 1.0s | ✅ finished · 1 step · 0.1s |
| 10 | Blog (announces in Hebrew) | ❌ stopped silently · 1 step · 0.1s | ✅ finished · 2 steps · 0.1s |
| 11 | Calculator | ✅ finished · 1 step · 0.1s | ✅ finished · 1 step · 0.1s |
| 12 | Weather widget (search first) | ✅ finished · 2 steps · 0.1s | ✅ finished · 2 steps · 0.1s |
| 13 | Kanban board (tasks left open) | ❌ stopped silently · 1 step · 0.1s | ✅ finished · 3 steps · 0.2s |
| 14 | Invoice page (429 ×3) | ❌ error · 1 step · 1.0s · “Fizz is very busy right now. Please try again in a moment.” | ✅ finished · 1 step · 4.1s |
| 15 | Chat UI (ends on a colon) | ❌ stopped silently · 1 step · 0.1s | ✅ finished · 2 steps · 0.1s |
| | **Finished without typing "continue"** | **8/15 (53%)** | **15/15 (100%)** |
| | **Silent stops** | **5** | **0** |

"Stopped silently" = the run ended with files missing and nothing told the user why. In the old loop the page then
ran its checks on whatever existed and showed it as finished.

## 2. Real models (manual — not run yet)

This needs the Fizz AI key, which this repository's test environment doesn't have, so these columns are empty
until someone runs them. On fizz.raneddie.com → Fizz DEV, with **Steps per task** at 40 and **Keep working when I
leave** on, give each task above as a new chat in a new project, without helping it. Record:

- **Finished?** — ended with a summary and every expected file, without you typing anything.
- **Steps** — the step number on the last reply.
- **Reminders** — the "… asked it to do it" / "tasks are still open" lines.
- **Stalls** — any time it stopped and you had to press Keep going (and why, from its last line).
- **Errors** — red notices, and "Switched to …" lines.
- **Time** — from sending to the last reply.

| # | Model | Finished? | Steps | Reminders | Stalls | Errors / switches | Time | Notes |
|---|---|---|---|---|---|---|---|---|
| 1–15 | z-ai/glm-4.6 | | | | | | | |
| 1–15 | moonshotai/kimi-k2 | | | | | | | |
| 1–15 | google/gemini-flash | | | | | | | |

Run it before and after each big change to the loop or the prompt, and keep the old rows.

## What the loop does now (for reading the results)

- **Continue rule** — a Build reply that wrote nothing and called no tool, ended by announcing its next step
  ("Now I'll…", "Let me…", "עכשיו אצור…", or a trailing colon), or left tasks open in its `<fizz-plan>`, gets an
  automatic "Continue — do it now" (at most 3 in a row; real progress resets the count). After the third it stops
  with one line saying why, and **Keep going**.
- **Done means verified** — `<fizz-done>summary</fizz-done>` ends the task, then Fizz DEV's 5 checks run and send
  problems back. A reply with work, no announcement and no open tasks also counts as done (some models forget the tag).
- **Step budget** — 40 by default (Settings → Fizz DEV → Steps per task, up to 200); at the limit it pauses with
  **Keep going**, never silently.
- **Errors** — busy / rate-limited / dropped calls are retried after 1 s, 3 s, 9 s (the cloud runner adds 30 s and
  60 s), honouring Retry-After. Fizz AI switches to the next model in `FIZZ_FALLBACK_MODELS` at once on a daily or
  free-tier limit, an unavailable model, or a model that stays busy, and the reply shows "Switched to GLM 4.6 — Kimi
  K2 is busy". A cloud run that still can't reach the AI pauses (Resume carries on from the same step) instead of failing.
- **Context** — the page summarises at 70 % of the context; the cloud runner shortens older messages before they
  overflow and retries once when the model says the conversation is too long.

Code: `netlify/lib/agent-core.mjs` (`nextStep`, `announcesWork`, `splitDone`, `nudgeText`, `providerRetry`),
`netlify/lib/runner/agent-runner.mjs`, `netlify/lib/ai-chat-core.mjs`, `static-site/assets/dev.js`.
Tests: `tests/netlify/agent-core.test.mjs`, `tests/netlify/cloud-runner.test.mjs`, `tests/netlify/functions.test.mjs`,
`tests/e2e/agent-loop.mjs` (the page in a real browser).
