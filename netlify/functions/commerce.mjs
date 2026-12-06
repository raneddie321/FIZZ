import { error, json, readJson, sameOrigin } from "../lib/util.mjs";
import { requireUser } from "../lib/auth.mjs";
import { clerkConfigured, sessionUser } from "../lib/clerk.mjs";
import { kvConfigured } from "../lib/kv.mjs";
import { applyEvent, billingConfigured, checkout, credits, portal, prices, verifyWebhook } from "../lib/billing.mjs";
import * as biz from "../lib/business.mjs";
import { PAID, isAdmin, planOf } from "../lib/plans.mjs";

// Payments (/api/billing, /api/stripe-webhook) and Fizz for Business (/api/business). One function on Vercel
// (api/account.mjs ?fn=…): the Hobby plan allows 12.
const errOut = (e) => (e.status && e.status < 500) || e.code ? error(e.status || 500, e.message, e.code || "error") : (console.error("[commerce]", e), error(502, "Something went wrong. Please try again."));

export async function stripeWebhook(req) {
  if (req.method !== "POST") return error(405, "Use POST.");
  const raw = await req.text();
  if (!verifyWebhook(raw, req.headers.get("stripe-signature"))) return error(400, "Bad signature.", "signature");
  let evt;
  try { evt = JSON.parse(raw); } catch { return error(400, "Bad JSON."); }
  try { return json(await applyEvent(evt, { setPromotion: biz.setPromotion })); }
  catch (e) { console.error("[stripe webhook]", e); return error(500, "Couldn't apply the event."); } // Stripe tries again
}

export async function billing(req) {
  if (!kvConfigured()) return error(503, "Payments need Fizz's storage (Upstash Redis) to be turned on.", "not_configured");
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "";
  try {
    if (action === "prices") return json({ enabled: billingConfigured(), prices: await prices() });
    if (!req.headers.get("authorization") && !sameOrigin(req)) return error(403, "Not allowed.");
    const who = await requireUser(req);
    if (who.response) return who.response;
    const origin = url.origin;
    if (action === "me") return json({ plan: await planOf(who.userId), credits: await credits(who.userId), enabled: billingConfigured() });
    if (req.method !== "POST") return error(405, "Use POST.");
    const body = await readJson(req, 10_000);
    if (action === "checkout") return json(await checkout(who.userId, String(body.product || ""), { origin, email: String(body.email || "").slice(0, 200), businessId: String(body.businessId || "") }));
    if (action === "portal") return json(await portal(who.userId, { origin }));
    return error(400, "Unknown action.");
  } catch (e) { return errOut(e); }
}

export async function business(req) {
  if (!kvConfigured() || !clerkConfigured()) return error(503, "Fizz for Business needs Fizz's storage (Upstash Redis) to be turned on.", "not_configured");
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "";
  try {
    // Public: matching a question, opening a card. Sponsored cards only for Free accounts (or signed out).
    if (action === "match") {
      const q = String(url.searchParams.get("q") || "").slice(0, 500);
      const uid = req.headers.get("authorization") ? await sessionUser(req).catch(() => null) : null;
      const ads = !uid || !PAID.has(await planOf(uid));
      return json({ results: await biz.match(q, { city: url.searchParams.get("city") || "", ads }) });
    }
    if (action === "click" && req.method === "POST") return json(await biz.click(String(url.searchParams.get("id") || "")));
    if (action === "categories") return json({ categories: biz.CATEGORIES });
    // The owner's own businesses, and review for the site's admins.
    if (!req.headers.get("authorization") && !sameOrigin(req)) return error(403, "Not allowed.");
    const who = await requireUser(req);
    if (who.response) return who.response;
    const uid = who.userId, admin = isAdmin(uid);
    if (action === "mine") return json({ businesses: await biz.mine(uid), admin, categories: biz.CATEGORIES });
    if (action === "save" && req.method === "POST") return json({ business: await biz.save(uid, await readJson(req, 20_000)) });
    if (action === "delete" && req.method === "POST") return json(await biz.remove(uid, String(url.searchParams.get("id") || ""), { admin }));
    if (action === "pending") { if (!admin) return error(403, "Only Fizz's team can review businesses."); return json({ businesses: await biz.pending() }); }
    if (action === "review" && req.method === "POST") {
      if (!admin) return error(403, "Only Fizz's team can review businesses.");
      const body = await readJson(req, 5_000);
      return json({ business: await biz.review(String(body.id || ""), body.decision === "approve" ? "approve" : "reject", body.note) });
    }
    return error(400, "Unknown action.");
  } catch (e) { return errOut(e); }
}
