// Fizz payments with PayPal (REST, no SDK). The buyer pays on PayPal's own page — with a PayPal account or a card
// as a guest — so card numbers never touch Fizz. What they bought is saved on their RanEddie ID account (Upstash
// Redis) exactly like Stripe purchases, so it works in every Fizz app.
//   one-time (credits): Orders v2 → approve on PayPal → capture when the buyer comes back (and the webhook)
//   subscriptions (Pro, Supreme, business promotion): Billing plans created automatically on first use
// Configuration (Vercel env, never in code): PAYPAL_CLIENT_ID, PAYPAL_SECRET, PAYPAL_ENV ("sandbox" | "live"),
// PAYPAL_WEBHOOK_ID (from the webhook added in developer.paypal.com). Prices in USD: FIZZ_PRICE_PRO,
// FIZZ_PRICE_SUPREME, FIZZ_PRICE_BUSINESS, FIZZ_PRICE_CREDITS_10/25/50 (defaults below).
import { redis } from "./kv.mjs";
import { env } from "./util.mjs";

const fail = (status, message, code = "error") => Object.assign(new Error(message), { status, code });
export const paypalConfigured = () => Boolean(env("PAYPAL_CLIENT_ID") && env("PAYPAL_SECRET"));
const live = () => env("PAYPAL_ENV") === "live";
const API = () => (live() ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
const K = (uid, part) => `fizz:u:${uid}:${part}`;
const MODE = () => (live() ? "live" : "sandbox");

export const CATALOG = {
  pro: { kind: "subscription", plan: "pro", name: "Fizz Pro", price: "FIZZ_PRICE_PRO", amount: 20 },
  supreme: { kind: "subscription", plan: "supreme", name: "Fizz Supreme", price: "FIZZ_PRICE_SUPREME", amount: 60 },
  business: { kind: "subscription", business: true, name: "Fizz for Business — promoted listing", price: "FIZZ_PRICE_BUSINESS", amount: 29 },
  credits_10: { kind: "payment", credits: 1000, name: "1,000 Fizz credits", price: "FIZZ_PRICE_CREDITS_10", amount: 10 },
  credits_25: { kind: "payment", credits: 2700, name: "2,700 Fizz credits", price: "FIZZ_PRICE_CREDITS_25", amount: 25 },
  credits_50: { kind: "payment", credits: 5800, name: "5,800 Fizz credits", price: "FIZZ_PRICE_CREDITS_50", amount: 50 },
};
export const amountOf = (product) => {
  const p = CATALOG[product];
  const n = Number(env(p.price));
  return (n > 0 ? n : p.amount).toFixed(2);
};

// ---------- PayPal API ----------
let tok = { value: "", until: 0 };
async function token() {
  if (tok.value && tok.until > Date.now() + 60_000) return tok.value;
  const res = await fetch(`${API()}/v1/oauth2/token`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${env("PAYPAL_CLIENT_ID")}:${env("PAYPAL_SECRET")}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=client_credentials" });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) { console.error("[paypal] token", res.status, j.error_description || j.error); throw fail(502, "Payments are unavailable right now. Please try again.", "paypal"); }
  tok = { value: j.access_token, until: Date.now() + Number(j.expires_in || 300) * 1000 };
  return tok.value;
}
export async function pp(path, body = null, { method = body ? "POST" : "GET", requestId } = {}) {
  const res = await fetch(`${API()}${path}`, { method, headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", Prefer: "return=representation", ...(requestId ? { "PayPal-Request-Id": requestId } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) { console.error("[paypal]", path, res.status, j?.name, j?.message, JSON.stringify(j?.details || []).slice(0, 300)); throw Object.assign(fail(502, "Payments are unavailable right now. Please try again.", "paypal"), { paypal: j?.name || "", httpStatus: res.status }); }
  return j;
}
export const _resetToken = () => { tok = { value: "", until: 0 }; };

// ---------- who bought what (custom_id = "uid|product|businessId") ----------
const packId = (uid, product, businessId = "") => `${uid}|${product}|${businessId}`.slice(0, 127);
export function parseId(s) {
  const [uid, product, businessId = ""] = String(s || "").split("|");
  if (!/^user_\w+$/.test(uid || "") || !CATALOG[product]) return null;
  return { uid, product, businessId };
}

// Subscription plans are created in PayPal on first use and remembered (per sandbox/live and price).
async function planId(product) {
  const amount = amountOf(product);
  const key = `fizz:paypal:${MODE()}:plan:${product}:${amount}`;
  const [have] = await redis([["GET", key]]);
  if (have) return have;
  const pkey = `fizz:paypal:${MODE()}:product`;
  let [prod] = await redis([["GET", pkey]]);
  if (!prod) {
    const p = await pp("/v1/catalogs/products", { name: "Fizz", description: "Fizz by RanEddie — AI chat and Fizz DEV", type: "SERVICE", category: "SOFTWARE" }, { requestId: `fizz-product-${MODE()}` });
    prod = p.id;
    await redis([["SET", pkey, prod]]);
  }
  const c = CATALOG[product];
  const plan = await pp("/v1/billing/plans", {
    product_id: prod, name: c.name, status: "ACTIVE",
    billing_cycles: [{ frequency: { interval_unit: "MONTH", interval_count: 1 }, tenure_type: "REGULAR", sequence: 1, total_cycles: 0, pricing_scheme: { fixed_price: { value: amount, currency_code: "USD" } } }],
    payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 2 },
  }, { requestId: `fizz-plan-${MODE()}-${product}-${amount}` });
  await redis([["SET", key, plan.id]]);
  return plan.id;
}

// ---------- buying ----------
const approveLink = (o) => (o.links || []).find((l) => l.rel === "approve" || l.rel === "payer-action")?.href;
/** Starts a purchase → { url } of PayPal's page. The buyer comes back to `back`?paypal=1&product=… */
export async function checkout(uid, product, { origin, back, businessId = "" }) {
  const c = CATALOG[product];
  if (!c) throw fail(400, "This product isn't for sale.", "no_price");
  if (c.plan) {
    const [raw] = await redis([["GET", K(uid, "plan")]]);
    let cur = null; try { cur = raw ? JSON.parse(raw) : null; } catch {}
    if (cur && cur.until > Date.now() && cur.plan === c.plan && cur.status !== "CANCELLED") throw fail(409, `You already have ${c.name}.`, "already");
  }
  const ret = `${origin}${back}?paypal=1&product=${encodeURIComponent(product)}`;
  const cancel = `${origin}${back}?canceled=1`;
  const custom = packId(uid, product, businessId);
  if (c.kind === "payment") {
    const o = await pp("/v2/checkout/orders", {
      intent: "CAPTURE",
      purchase_units: [{ custom_id: custom, description: c.name, amount: { currency_code: "USD", value: amountOf(product) } }],
      payment_source: { paypal: { experience_context: { brand_name: "Fizz", shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW", return_url: ret, cancel_url: cancel } } },
    });
    const url = approveLink(o);
    if (!url) throw fail(502, "PayPal didn't open a payment page. Please try again.", "paypal");
    return { url, provider: "paypal" };
  }
  const s = await pp("/v1/billing/subscriptions", {
    plan_id: await planId(product), custom_id: custom,
    application_context: { brand_name: "Fizz", shipping_preference: "NO_SHIPPING", user_action: "SUBSCRIBE_NOW", return_url: ret, cancel_url: cancel },
  });
  const url = approveLink(s);
  if (!url) throw fail(502, "PayPal didn't open a payment page. Please try again.", "paypal");
  return { url, provider: "paypal" };
}

/** PayPal's own page for the buyer's subscriptions (change card, cancel). */
export const manageUrl = () => (live() ? "https://www.paypal.com/myaccount/autopay/" : "https://www.sandbox.paypal.com/myaccount/autopay/");

// ---------- applying what PayPal says (shared by the return page and the webhook) ----------
async function once(key) { const [ok] = await redis([["SET", key, "1", "NX", "EX", "31536000"]]); return Boolean(ok); }

/** The account's purchase history (newest first, last 40): shown in Settings → Plan. Each `ref` is recorded once. */
export async function record(uid, entry) {
  if (!(await once(`fizz:paypal:hist:${entry.ref}`))) return;
  const [raw] = await redis([["GET", K(uid, "purchases")]]);
  let list = []; try { list = raw ? JSON.parse(raw) : []; } catch {}
  list.unshift({ at: Date.now(), ...entry });
  await redis([["SET", K(uid, "purchases"), JSON.stringify(list.slice(0, 40))]]);
}
export async function history(uid) {
  const [raw] = await redis([["GET", K(uid, "purchases")]]);
  try { return raw ? JSON.parse(raw) : []; } catch { return []; }
}

/** A completed capture of a credits order → credits, once per capture. */
export async function applyCapture(cap) {
  const who = parseId(cap?.custom_id);
  if (!who || cap.status !== "COMPLETED") return { ignored: true };
  const c = CATALOG[who.product];
  if (!c.credits) return { ignored: true };
  if (!(await once(`fizz:paypal:cap:${cap.id}`))) return { duplicate: true, uid: who.uid };
  await redis([["INCRBY", K(who.uid, "credits"), String(c.credits)]]);
  await record(who.uid, { kind: "credits", product: who.product, name: c.name, amount: Number(cap.amount?.value) || Number(amountOf(who.product)), currency: cap.amount?.currency_code || "USD", ref: `cap:${cap.id}` });
  return { ok: true, uid: who.uid, credits: c.credits };
}
/** A refunded or reversed credits capture takes the credits back (never below zero), once. */
export async function applyRefund(cap) {
  const who = parseId(cap?.custom_id);
  if (!who || !CATALOG[who.product].credits) return { ignored: true };
  if (!(await once(`fizz:paypal:refund:${cap.id}`))) return { duplicate: true };
  const [left] = await redis([["INCRBY", K(who.uid, "credits"), String(-CATALOG[who.product].credits)]]);
  if (Number(left) < 0) await redis([["SET", K(who.uid, "credits"), "0"]]);
  await record(who.uid, { kind: "refund", product: who.product, name: `Refund: ${CATALOG[who.product].name}`, ref: `refund:${cap.id}` });
  return { ok: true };
}

/** The subscription as PayPal has it now → plan / promotion on the account. A newer plan replaces an older one
 * (and the older PayPal subscription is cancelled, so nobody pays twice); events about an old one never undo it. */
export async function applySubscription(sub, { setPromotion } = {}) {
  const who = parseId(sub?.custom_id);
  if (!who) return { ignored: true };
  const c = CATALOG[who.product];
  if (c.kind !== "subscription") return { ignored: true };
  const [raw] = await redis([["GET", K(who.uid, "plan")]]);
  let cur = null; try { cur = raw ? JSON.parse(raw) : null; } catch {}
  const next = Date.parse(sub.billing_info?.next_billing_time || "") || 0;
  const started = Date.parse(sub.start_time || sub.create_time || "") || Date.now();
  const status = String(sub.status || "");
  let until;
  if (status === "ACTIVE") until = Math.max(next || Date.now() + 31 * 86_400_000, Date.now()) + 3 * 86_400_000; // 3 days' grace
  else if (status === "CANCELLED" || status === "SUSPENDED") until = c.plan ? (cur?.sub === sub.id ? cur.until : 0) : (next || Date.now()); // keep what was paid for
  else until = 0; // EXPIRED, APPROVAL_PENDING, …
  if (c.plan) {
    const curLive = cur && cur.until > Date.now();
    const mine = !cur || cur.sub === sub.id || !curLive || (status === "ACTIVE" && started >= (cur.started || 0));
    if (mine) {
      if (status === "ACTIVE" && curLive && cur.sub && cur.sub !== sub.id && cur.provider === "paypal" && cur.status !== "CANCELLED") {
        await cancelAtPaypal(cur.sub, "Changed to another Fizz plan").catch((e) => console.error("[paypal] cancel old plan", e.message));
      }
      if (until > Date.now()) await redis([["SET", K(who.uid, "plan"), JSON.stringify({ plan: c.plan, until, sub: sub.id, provider: "paypal", status: status === "ACTIVE" ? "ACTIVE" : status, started, renews: status === "ACTIVE" ? next || null : null, amount: Number(sub.billing_info?.last_payment?.amount?.value) || Number(amountOf(who.product)) })]]);
      else if (cur?.sub === sub.id) await redis([["DEL", K(who.uid, "plan")]]);
    }
  }
  if (c.business && who.businessId) {
    if (setPromotion) await setPromotion(who.businessId, who.uid, until);
    await redis([["HSET", K(who.uid, "promos"), who.businessId, JSON.stringify({ sub: sub.id, status, until, renews: status === "ACTIVE" ? next || null : null })]]);
  }
  if (status === "ACTIVE") await record(who.uid, { kind: "subscription", product: who.product, name: c.name, amount: Number(amountOf(who.product)), currency: "USD", ref: `sub:${sub.id}` });
  if (status === "CANCELLED") await record(who.uid, { kind: "cancel", product: who.product, name: `${c.name} cancelled`, ref: `cancel:${sub.id}` });
  return { ok: true, uid: who.uid, status, plan: c.plan || null };
}

async function cancelAtPaypal(subId, reason) {
  try { await pp(`/v1/billing/subscriptions/${subId}/cancel`, { reason: String(reason).slice(0, 120) }); }
  catch (e) { if (e.paypal !== "UNPROCESSABLE_ENTITY" && e.httpStatus !== 422) throw e; } // already cancelled
}
/** The buyer cancels from Fizz's settings: PayPal stops renewing; the plan stays until the paid period ends. */
export async function cancel(uid, { businessId = "" } = {}, opts = {}) {
  let subId = "";
  if (businessId) {
    const [raw] = await redis([["HGET", K(uid, "promos"), businessId]]);
    try { subId = JSON.parse(raw || "{}").sub || ""; } catch {}
  } else {
    const [raw] = await redis([["GET", K(uid, "plan")]]);
    try { const p = JSON.parse(raw || "{}"); if (p.provider === "paypal") subId = p.sub || ""; } catch {}
  }
  if (!subId) throw fail(404, "There's no PayPal subscription to cancel.", "no_subscription");
  await cancelAtPaypal(subId, "Cancelled from Fizz settings");
  const sub = await pp(`/v1/billing/subscriptions/${subId}`);
  if (parseId(sub.custom_id)?.uid !== uid) throw fail(403, "This subscription belongs to another account.");
  return applySubscription(sub, opts);
}
/** The account's promotions (business id → { sub, status, until, renews }). */
export async function promotions(uid) {
  const [flat] = await redis([["HGETALL", K(uid, "promos")]]);
  const out = {};
  for (let i = 0; flat && i < flat.length; i += 2) { try { out[flat[i]] = JSON.parse(flat[i + 1]); } catch {} }
  return out;
}

/** The buyer is back from PayPal: capture the order / read the subscription, for the buyer only. */
export async function confirmReturn(uid, { token: orderId = "", subscriptionId = "" }, opts = {}) {
  if (subscriptionId) {
    if (!/^I-[\w-]{6,40}$/.test(subscriptionId)) throw fail(400, "Bad subscription.");
    const sub = await pp(`/v1/billing/subscriptions/${subscriptionId}`);
    if (parseId(sub.custom_id)?.uid !== uid) throw fail(403, "This purchase belongs to another account.");
    return applySubscription(sub, opts);
  }
  if (!/^[\w-]{6,40}$/.test(orderId)) throw fail(400, "Bad order.");
  let order = await pp(`/v2/checkout/orders/${orderId}`);
  if (parseId(order.purchase_units?.[0]?.custom_id)?.uid !== uid) throw fail(403, "This purchase belongs to another account.");
  if (order.status === "APPROVED") {
    try { order = await pp(`/v2/checkout/orders/${orderId}/capture`, {}, { requestId: `fizz-cap-${orderId}` }); }
    catch (e) { if (e.paypal === "UNPROCESSABLE_ENTITY") throw fail(402, "PayPal declined the payment. Please try another card or account.", "declined"); throw e; }
  }
  const cap = order.purchase_units?.[0]?.payments?.captures?.[0];
  if (!cap) return { pending: true };
  return applyCapture({ ...cap, custom_id: cap.custom_id || order.purchase_units[0].custom_id });
}

// ---------- webhook ----------
/** Asks PayPal whether a webhook delivery is genuine. */
export async function verifyWebhook(headers, evt) {
  const id = env("PAYPAL_WEBHOOK_ID");
  if (!id) return false;
  const h = (n) => headers.get(n) || "";
  if (!h("paypal-transmission-id") || !h("paypal-transmission-sig")) return false;
  const r = await pp("/v1/notifications/verify-webhook-signature", {
    auth_algo: h("paypal-auth-algo"), cert_url: h("paypal-cert-url"), transmission_id: h("paypal-transmission-id"),
    transmission_sig: h("paypal-transmission-sig"), transmission_time: h("paypal-transmission-time"), webhook_id: id, webhook_event: evt,
  });
  return r.verification_status === "SUCCESS";
}
/** Applies one webhook event, once. Subscriptions are re-read from PayPal, never trusted from the body alone. */
export async function applyEvent(evt, opts = {}) {
  if (!evt?.id || !(await once(`fizz:paypal:evt:${evt.id}`))) return { duplicate: true };
  try { return await applyEventOnce(evt, opts); }
  catch (e) { await redis([["DEL", `fizz:paypal:evt:${evt.id}`]]); throw e; } // PayPal delivers it again
}
async function applyEventOnce(evt, opts) {
  const r = evt.resource || {};
  const t = String(evt.event_type || "");
  if (t === "PAYMENT.CAPTURE.COMPLETED") return applyCapture(r);
  if (t === "PAYMENT.CAPTURE.REFUNDED" || t === "PAYMENT.CAPTURE.REVERSED") {
    // A refund event's resource is the refund; the capture it belongs to carries custom_id.
    const capId = t === "PAYMENT.CAPTURE.REVERSED" ? r.id : (r.links || []).find((l) => l.rel === "up")?.href?.split("/").pop();
    const cap = capId ? await pp(`/v2/payments/captures/${capId}`) : r;
    return applyRefund({ ...cap, custom_id: cap.custom_id || r.custom_id });
  }
  const subId = t.startsWith("BILLING.SUBSCRIPTION.") ? r.id : t.startsWith("PAYMENT.SALE.") ? r.billing_agreement_id : "";
  if (subId) return applySubscription(await pp(`/v1/billing/subscriptions/${subId}`), opts);
  return { ignored: true };
}
