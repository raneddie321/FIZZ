import { error, json, readJson, sameOrigin } from "../lib/util.mjs";
import { requireUser } from "../lib/auth.mjs";
import { clerkConfigured, sessionUser } from "../lib/clerk.mjs";
import { kvConfigured, redis } from "../lib/kv.mjs";
import { applyEvent, billingConfigured, checkout, credits, planRecord, portal, prices, usedToday, verifyWebhook } from "../lib/billing.mjs";
import * as paypal from "../lib/paypal.mjs";
import * as biz from "../lib/business.mjs";
import { PAID, PLAN_NAMES, creditsPerMessage, dailyLimit, isAdmin, namedPlan, planOf } from "../lib/plans.mjs";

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

// PayPal tells Fizz what happened. Genuine deliveries only (PayPal checks its own signature for us).
export async function paypalWebhook(req) {
  if (req.method !== "POST") return error(405, "Use POST.");
  if (!paypal.paypalConfigured()) return error(503, "PayPal isn't set up on Fizz yet.", "not_configured");
  let evt;
  try { evt = JSON.parse(await req.text()); } catch { return error(400, "Bad JSON."); }
  try { if (!(await paypal.verifyWebhook(req.headers, evt))) return error(400, "Bad signature.", "signature"); }
  catch (e) { console.error("[paypal webhook] verify", e); return error(502, "Couldn't check the event."); }
  try { return json(await paypal.applyEvent(evt, { setPromotion: biz.setPromotion })); }
  catch (e) { console.error("[paypal webhook]", e); return error(500, "Couldn't apply the event."); } // PayPal tries again
}

// PayPal first when it's set up; Stripe otherwise (both can be configured; Stripe stays for later).
const usePaypal = () => paypal.paypalConfigured();
const anyConfigured = () => paypal.paypalConfigured() || billingConfigured();
const backFor = (product) => (product === "business" ? "/business.html" : product.startsWith("credits") ? "/pricing.html" : "/chat.html");
function paypalPrices() {
  return Object.fromEntries(Object.entries(paypal.CATALOG).map(([id, c]) => [id, { amount: Number(paypal.amountOf(id)), currency: "USD", interval: c.kind === "subscription" ? "month" : null, ...(c.credits ? { credits: c.credits } : {}) }]));
}

/** Everything Settings → Plan shows: plan, renewal, today's usage, credits, purchases and promotions. */
async function accountSummary(uid) {
  const plan = await planOf(uid);
  const rec = await planRecord(uid);
  const named = namedPlan(uid);
  const [left, used, history, promos, mine] = await Promise.all([credits(uid), usedToday(uid), paypal.history(uid).catch(() => []), paypal.promotions(uid).catch(() => ({})), biz.mine(uid).catch(() => [])]);
  const names = Object.fromEntries(mine.map((b) => [b.id, b.name]));
  return {
    enabled: anyConfigured(), provider: usePaypal() ? "paypal" : billingConfigured() ? "stripe" : null,
    plan, planName: PLAN_NAMES[plan] || plan,
    subscription: rec && !named ? { status: rec.status || "ACTIVE", provider: rec.provider || "stripe", until: rec.until, renews: rec.status === "CANCELLED" ? null : rec.renews || null, amount: rec.amount || null, since: rec.started || null } : null,
    granted: Boolean(named),
    usage: { used: Math.min(used, dailyLimit(plan)), limit: dailyLimit(plan), resets: "00:00 UTC" },
    credits: left, creditsPerMessage: creditsPerMessage(),
    history,
    promotions: Object.entries(promos).map(([id, p]) => ({ businessId: id, name: names[id] || "Your business", ...p })).filter((p) => p.until > Date.now() || p.status === "ACTIVE"),
    manageUrl: usePaypal() ? paypal.manageUrl() : null,
    prices: usePaypal() ? paypalPrices() : await prices().catch(() => null),
  };
}

export async function billing(req) {
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "";
  if (action !== "prices" && !kvConfigured()) return error(503, "Payments need Fizz's storage (Upstash Redis) to be turned on.", "not_configured");
  try {
    if (action === "prices") return json({ enabled: anyConfigured(), provider: usePaypal() ? "paypal" : billingConfigured() ? "stripe" : null, prices: usePaypal() ? paypalPrices() : await prices() });
    if (!req.headers.get("authorization") && !sameOrigin(req)) return error(403, "Not allowed.");
    const who = await requireUser(req);
    if (who.response) return who.response;
    const origin = url.origin;
    if (action === "me") return json(await accountSummary(who.userId));
    if (action === "cancel" && req.method === "POST") {
      if (!usePaypal()) return error(503, "PayPal isn't set up on Fizz yet.", "not_configured");
      const body = await readJson(req, 5_000);
      await paypal.cancel(who.userId, { businessId: String(body.businessId || "") }, { setPromotion: biz.setPromotion });
      return json(await accountSummary(who.userId));
    }
    if (req.method !== "POST") return error(405, "Use POST.");
    const body = await readJson(req, 10_000);
    if (action === "checkout" && usePaypal()) {
      const product = String(body.product || ""), businessId = String(body.businessId || "");
      if (product === "business" && !/^[\w-]{4,40}$/.test(businessId)) return error(400, "Choose the business to promote.");
      return json(await paypal.checkout(who.userId, product, { origin, back: backFor(product), businessId }));
    }
    if (action === "paypal-return") {
      if (!usePaypal()) return error(503, "PayPal isn't set up on Fizz yet.", "not_configured");
      const r = await paypal.confirmReturn(who.userId, { token: String(body.token || ""), subscriptionId: String(body.subscriptionId || "") }, { setPromotion: biz.setPromotion });
      return json({ ...r, plan: await planOf(who.userId), credits: await credits(who.userId) });
    }
    if (action === "portal" && usePaypal()) {
      const [raw] = await redis([["GET", `fizz:u:${who.userId}:plan`]]);
      let provider = ""; try { provider = JSON.parse(raw || "{}").provider || ""; } catch {}
      if (!raw || provider === "paypal" || !billingConfigured()) return json({ url: paypal.manageUrl() });
    }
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
