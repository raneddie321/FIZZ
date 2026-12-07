import { handleChat } from "../../netlify/lib/ai-chat-core.mjs";
import { env, unseal } from "../../netlify/lib/util.mjs";
import { clientIp, quotaCounter } from "../../netlify/lib/vercel-adapter.mjs";
import { sessionUser } from "../../netlify/lib/clerk.mjs";
import { kvConfigured } from "../../netlify/lib/kv.mjs";
import { creditsPerMessage, dailyLimit, planOf } from "../../netlify/lib/plans.mjs";
import { spendCredits } from "../../netlify/lib/billing.mjs";

/** The signed-in account behind a message (page token or cloud run), with its plan's allowance. */
async function accountOf(req, run) {
  if (!kvConfigured()) return null;
  const uid = run?.u || (req.headers.get("authorization") ? await sessionUser(req).catch(() => null) : null);
  if (!uid || !/^user_\w+$/.test(uid)) return null;
  const plan = await planOf(uid);
  return { uid, plan, limit: dailyLimit(plan), spend: () => spendCredits(uid, creditsPerMessage()) };
}

export async function POST(req) {
  // Fizz Code's cloud runner sends a sealed run token instead of coming from the page.
  const tok = req.headers.get("x-fizz-run");
  const run = tok ? unseal(tok) : null;
  if (tok && run?.kind !== "run") return new Response(JSON.stringify({ error: { code: "run_token", message: "The cloud run's token expired." } }), { status: 401, headers: { "Content-Type": "application/json" } });
  const account = await accountOf(req, run).catch(() => null);
  return handleChat(req, { env, ip: clientIp(req), bump: quotaCounter(env), run, account });
}
export const GET = POST;
