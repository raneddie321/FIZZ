// One Vercel function for the small RanEddie ID endpoints (the Hobby plan allows 12 functions per deployment):
// /api/account (settings in the account), /api/email-taken (sign-up step 1) and /api/app-ticket (signing in to the app).
import account from "../netlify/functions/account.mjs";
import emailTaken from "../netlify/functions/email-taken.mjs";
import appTicket from "../netlify/functions/app-ticket.mjs";
import { route } from "../netlify/lib/vercel-adapter.mjs";
const pick = (req, ctx) => {
  const fn = new URL(req.url).searchParams.get("fn");
  return (fn === "email-taken" ? emailTaken : fn === "app-ticket" ? appTicket : account)(req, ctx);
};
export const { GET, POST, PUT } = route(pick, []);
