// Fizz plans. Until payments exist, the site owner names the paying accounts in Vercel:
//   FIZZ_PLANS = "user_abc:pro, user_def:supreme"   (RanEddie ID user ids)
// Everyone else is on Free. What each plan allows:
//   free       — Fizz chat in the cloud with Fizz's own models; Fizz DEV only in the desktop app / CLI (local, credits)
//   pro+       — Fizz DEV in the browser and the cloud too, every model
import { env } from "./util.mjs";

export const PLANS = ["free", "pro", "supreme", "teams", "enterprise"];
export const PAID = new Set(["pro", "supreme", "teams", "enterprise"]);

export function planOf(uid) {
  for (const entry of String(env("FIZZ_PLANS") || "").split(",")) {
    const [id, plan] = entry.split(":").map((s) => s.trim());
    if (id && id === uid && PLANS.includes(plan)) return plan;
  }
  return "free";
}
/** Fizz DEV in the browser and the cloud sandbox: paid plans only. */
export const canUseDevInBrowser = (plan) => PAID.has(plan);
