import { error } from "../lib/util.mjs";
import { clerkConfigured, sessionUser, signInTicket } from "../lib/clerk.mjs";

// Signing in to the Fizz app (Android): the app opens fizz.raneddie.com/app-auth.html in a browser tab, where the user
// signs in with RanEddie ID (Google works there). That page sends its session token here (?t=), and this answers with a
// redirect to fizzapp://auth?ticket=… — a one-time, 2-minute ticket the app's own RanEddie ID session is made from.
export default async (req) => {
  if (!clerkConfigured()) return error(503, "RanEddie ID isn't configured on this server yet.", "not_configured");
  const url = new URL(req.url);
  const t = url.searchParams.get("t") || "";
  const uid = t ? await sessionUser(new Request(req.url, { headers: { authorization: `Bearer ${t}` } })).catch(() => null) : null;
  if (!uid) return Response.redirect(`${url.origin}/app-auth.html?again=1`, 302);
  try {
    const ticket = await signInTicket(uid);
    return new Response(null, { status: 302, headers: { Location: `fizzapp://auth?ticket=${encodeURIComponent(ticket)}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (e) {
    console.error("[app-ticket]", e.message);
    return error(502, "Couldn't finish signing in to the app. Try again.");
  }
};
