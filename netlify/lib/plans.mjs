// Fizz plans: Free, Pro, Supreme, Teams, Enterprise. A paid plan comes from a live Stripe subscription saved on the
// RanEddie ID account (netlify/lib/billing.mjs). The site owner can also name accounts in Vercel —
// FIZZ_PLANS = "user_abc:pro, user_def:enterprise" — for Teams / Enterprise deals and testing.
//   free  — Fizz chat in the cloud with Fizz's own models; Fizz DEV only in the desktop app / CLI (local, credits)
//   pro+  — Fizz DEV in the browser and the cloud too, every model
import { env } from "./util.mjs";
import { subscriptionPlan } from "./billing.mjs";

export const PLANS = ["free", "pro", "supreme", "teams", "enterprise"];
export const PAID = new Set(["pro", "supreme", "teams", "enterprise"]);

export function namedPlan(uid) {
  for (const entry of String(env("FIZZ_PLANS") || "").split(",")) {
    const [id, plan] = entry.split(":").map((s) => s.trim());
    if (id && id === uid && PLANS.includes(plan)) return plan;
  }
  return null;
}
/** The user's plan: a named deal, else a live subscription, else Free. */
export async function planOf(uid) {
  const named = namedPlan(uid);
  if (named) return named;
  const s = await subscriptionPlan(uid).catch(() => null);
  if (s?.plan) return s.plan;
  return "free";
}
export const isAdmin = (uid) => String(env("FIZZ_ADMINS") || "").split(",").map((s) => s.trim()).filter(Boolean).includes(uid);
/** Fizz DEV in the browser and the cloud sandbox: paid plans only. */
export const canUseDevInBrowser = (plan) => PAID.has(plan);

// ---------- how much each plan gets ----------
// Fizz AI messages per day (UTC) on Fizz's own key; after that, each message uses credits. Vercel can override:
// FIZZ_LIMIT_FREE, FIZZ_LIMIT_PRO, FIZZ_LIMIT_SUPREME, FIZZ_LIMIT_TEAMS, FIZZ_LIMIT_ENTERPRISE, FIZZ_CREDITS_PER_MESSAGE.
const DEFAULT_LIMITS = { free: 50, pro: 500, supreme: 2000, teams: 1000, enterprise: 5000 };
export function dailyLimit(plan) {
  const p = PLANS.includes(plan) ? plan : "free";
  const n = Number(env(`FIZZ_LIMIT_${p.toUpperCase()}`) || (p === "free" ? env("FIZZ_DAILY_LIMIT") : ""));
  return n > 0 ? n : DEFAULT_LIMITS[p];
}
export const creditsPerMessage = () => Math.max(1, Number(env("FIZZ_CREDITS_PER_MESSAGE") || 2));
export const PLAN_NAMES = { free: "Free", pro: "Pro", supreme: "Supreme", teams: "Teams", enterprise: "Enterprise" };
