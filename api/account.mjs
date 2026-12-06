// One Vercel function for the small RanEddie ID endpoints (the Hobby plan allows 12 functions per deployment):
// /api/account (settings in the account), /api/email-taken (sign-up step 1), /api/app-ticket (signing in to the app),
// /api/billing, /api/paypal-webhook and /api/stripe-webhook (payments) and /api/business (Fizz for Business).
import account from "../netlify/functions/account.mjs";
import emailTaken from "../netlify/functions/email-taken.mjs";
import appTicket from "../netlify/functions/app-ticket.mjs";
import { billing, business, paypalWebhook, stripeWebhook } from "../netlify/functions/commerce.mjs";
import { route } from "../netlify/lib/vercel-adapter.mjs";
const pick = (req, ctx) => {
  const fn = new URL(req.url).searchParams.get("fn");
  const h = { "email-taken": emailTaken, "app-ticket": appTicket, billing, business, "stripe-webhook": stripeWebhook, "paypal-webhook": paypalWebhook }[fn] || account;
  return h(req, ctx);
};
export const { GET, POST, PUT, DELETE } = route(pick, []);
