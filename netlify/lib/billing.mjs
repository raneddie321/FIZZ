// Fizz payments with Stripe (REST, no SDK): subscriptions (Pro, Supreme), credit top-ups, and Fizz for Business
// promotion. What a user has is stored on their RanEddie ID account in Upstash Redis and read by every Fizz app
// (web, Android, later desktop and CLI) through /api/status — buy once, have it everywhere.
// Configuration (Vercel env, never in code): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and one price id per product
// (STRIPE_PRICE_PRO, STRIPE_PRICE_SUPREME, STRIPE_PRICE_CREDITS_10/25/50, STRIPE_PRICE_BUSINESS).
import { createHmac, timingSafeEqual } from "node:crypto";
import { redis } from "./kv.mjs";
import { env } from "./util.mjs";

export const PRODUCTS = {
  pro: { price: "STRIPE_PRICE_PRO", mode: "subscription", plan: "pro", name: "Fizz Pro" },
  supreme: { price: "STRIPE_PRICE_SUPREME", mode: "subscription", plan: "supreme", name: "Fizz Supreme" },
  credits_10: { price: "STRIPE_PRICE_CREDITS_10", mode: "payment", credits: 1000, name: "1,000 Fizz credits" },
  credits_25: { price: "STRIPE_PRICE_CREDITS_25", mode: "payment", credits: 2700, name: "2,700 Fizz credits" },
  credits_50: { price: "STRIPE_PRICE_CREDITS_50", mode: "payment", credits: 5800, name: "5,800 Fizz credits" },
  business: { price: "STRIPE_PRICE_BUSINESS", mode: "subscription", business: true, name: "Fizz for Business — promoted listing" },
};
const fail = (status, message, code = "error") => Object.assign(new Error(message), { status, code });
export const billingConfigured = () => Boolean(env("STRIPE_SECRET_KEY"));
const K = (uid, part) => `fizz:u:${uid}:${part}`;

async function stripe(path, params = null, method = params ? "POST" : "GET") {
  const body = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])) : undefined;
  const res = await fetch(`https://api.stripe.com/v1${path}`, { method, headers: { Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { console.error("[stripe]", path, res.status, j?.error?.message); throw fail(502, "Payments are unavailable right now. Please try again.", "stripe"); }
  return j;
}

// ---------- what a user has ----------
/** { plan, until } from a live subscription, else null. */
export async function subscriptionPlan(uid) {
  const [raw] = await redis([["GET", K(uid, "plan")]]);
  try { const p = raw ? JSON.parse(raw) : null; return p && p.until > Date.now() ? p : null; } catch { return null; }
}
/** Takes `n` credits if the account has them (never below zero) → true, else false. */
export async function spendCredits(uid, n) {
  const [left] = await redis([["INCRBY", K(uid, "credits"), String(-n)]]);
  if (Number(left) >= 0) return true;
  await redis([["INCRBY", K(uid, "credits"), String(n)]]);
  return false;
}
/** Fizz AI messages this account sent today (UTC). */
export async function usedToday(uid) {
  const [n] = await redis([["GET", `fizz-quota:${new Date().toISOString().slice(0, 10)}/acct/${uid}`]]);
  return Number(n) || 0;
}
export async function planRecord(uid) {
  const [raw] = await redis([["GET", K(uid, "plan")]]);
  try { const p = raw ? JSON.parse(raw) : null; return p && p.until > Date.now() ? p : null; } catch { return null; }
}
export async function credits(uid) { const [n] = await redis([["GET", K(uid, "credits")]]); return Number(n) || 0; }
async function billingRecord(uid) { const [raw] = await redis([["GET", K(uid, "billing")]]); try { return raw ? JSON.parse(raw) : {}; } catch { return {}; } }

// ---------- buying ----------
/** A Stripe Checkout page for a product → { url }. */
export async function checkout(uid, product, { origin, email = "", businessId = "" } = {}) {
  if (!billingConfigured()) throw fail(503, "Payments aren't set up on Fizz yet.", "not_configured");
  const p = PRODUCTS[product];
  const price = p && env(p.price);
  if (!p || !price) throw fail(400, "This product isn't for sale yet.", "no_price");
  if (p.business && !/^[\w-]{4,40}$/.test(businessId)) throw fail(400, "Choose the business to promote.");
  const rec = await billingRecord(uid);
  const back = p.business ? "/business.html" : p.mode === "payment" ? "/pricing.html" : "/chat.html";
  const meta = { uid, product, ...(businessId ? { businessId } : {}) };
  const params = {
    mode: p.mode, "line_items[0][price]": price, "line_items[0][quantity]": 1,
    success_url: `${origin}${back}?paid=${product}`, cancel_url: `${origin}${back}?canceled=1`,
    client_reference_id: uid, allow_promotion_codes: "true",
    ...(rec.customer ? { customer: rec.customer } : email ? { customer_email: email } : {}),
    ...Object.fromEntries(Object.entries(meta).map(([k, v]) => [`metadata[${k}]`, v])),
    ...(p.mode === "subscription" ? Object.fromEntries(Object.entries(meta).map(([k, v]) => [`subscription_data[metadata][${k}]`, v])) : {}),
  };
  const s = await stripe("/checkout/sessions", params);
  return { url: s.url };
}
/** Stripe's billing portal (change plan, card, cancel, invoices) → { url }. */
export async function portal(uid, { origin }) {
  if (!billingConfigured()) throw fail(503, "Payments aren't set up on Fizz yet.", "not_configured");
  const rec = await billingRecord(uid);
  if (!rec.customer) throw fail(404, "You don't have any purchases yet.", "no_customer");
  const s = await stripe("/billing_portal/sessions", { customer: rec.customer, return_url: `${origin}/pricing.html` });
  return { url: s.url };
}
/** Prices to show on the site, read from Stripe (cached 10 minutes). */
let priceCache = { at: 0, data: null };
export async function prices() {
  if (!billingConfigured()) return null;
  if (priceCache.data && Date.now() - priceCache.at < 600_000) return priceCache.data;
  const out = {};
  for (const [id, p] of Object.entries(PRODUCTS)) {
    const pid = env(p.price);
    if (!pid) continue;
    try {
      const pr = await stripe(`/prices/${encodeURIComponent(pid)}`);
      out[id] = { amount: pr.unit_amount / 100, currency: String(pr.currency || "usd").toUpperCase(), interval: pr.recurring?.interval || null, ...(p.credits ? { credits: p.credits } : {}) };
    } catch {}
  }
  priceCache = { at: Date.now(), data: out };
  return out;
}

// ---------- Stripe tells Fizz what happened (webhook) ----------
/** Checks Stripe's signature (Stripe-Signature: t=…,v1=…) on the raw body. */
export function verifyWebhook(raw, header, secret = env("STRIPE_WEBHOOK_SECRET"), now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(",").map((kv) => kv.split("=")).filter((x) => x.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  const sigs = String(header).split(",").filter((kv) => kv.trim().startsWith("v1=")).map((kv) => kv.trim().slice(3));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > 300 || !sigs.length) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return sigs.some((s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

/** Applies one Stripe event. Each event is applied once. `setPromotion(businessId, until)` comes from business.mjs. */
export async function applyEvent(evt, { setPromotion } = {}) {
  const [first] = await redis([["SET", `fizz:stripe:evt:${evt.id}`, "1", "NX", "EX", "2592000"]]);
  if (!first) return { duplicate: true };
  const o = evt.data?.object || {};
  const meta = o.metadata || {};
  const uid = meta.uid || o.client_reference_id;
  if (!uid || !/^user_[\w]+$/.test(uid)) return { ignored: true };
  if (evt.type === "checkout.session.completed") {
    if (o.customer) { const rec = await billingRecord(uid); await redis([["SET", K(uid, "billing"), JSON.stringify({ ...rec, customer: o.customer })]]); }
    const p = PRODUCTS[meta.product];
    if (p?.credits && o.payment_status === "paid") await redis([["INCRBY", K(uid, "credits"), String(p.credits)]]);
    return { ok: true };
  }
  if (evt.type.startsWith("customer.subscription.")) {
    const p = PRODUCTS[meta.product];
    if (!p) return { ignored: true };
    const live = evt.type !== "customer.subscription.deleted" && ["active", "trialing", "past_due"].includes(o.status);
    const until = live ? Number(o.current_period_end || o.items?.data?.[0]?.current_period_end || 0) * 1000 + 3 * 86_400_000 : 0; // 3 days' grace for a late renewal
    if (p.plan) {
      if (live) await redis([["SET", K(uid, "plan"), JSON.stringify({ plan: p.plan, until, sub: o.id })]]);
      else { const cur = await subscriptionPlan(uid); if (!cur || cur.sub === o.id) await redis([["DEL", K(uid, "plan")]]); }
    }
    if (p.business && meta.businessId && setPromotion) await setPromotion(meta.businessId, uid, until);
    return { ok: true };
  }
  return { ignored: true };
}
