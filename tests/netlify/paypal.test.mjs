// PayPal payments against a fake PayPal API: checkout pages, plans created once, the buyer's return (capture /
// subscription), webhooks (verified by PayPal, applied once, re-read from PayPal), refunds and other accounts.
import assert from "node:assert/strict";

Object.assign(process.env, { PAYPAL_CLIENT_ID: "cid", PAYPAL_SECRET: "sec", PAYPAL_ENV: "sandbox", PAYPAL_WEBHOOK_ID: "WH-1" });
const kv = await import("../../netlify/lib/kv.mjs");
kv.resetMemoryStore();
const paypal = await import("../../netlify/lib/paypal.mjs");
const { planOf } = await import("../../netlify/lib/plans.mjs");
const billing = await import("../../netlify/lib/billing.mjs");
const biz = await import("../../netlify/lib/business.mjs");
const { paypalWebhook } = await import("../../netlify/functions/commerce.mjs");

// ---------- fake PayPal ----------
const calls = [];
const orders = {}, subs = {}, captures = {};
let n = 0, verifyOk = true, captureFails = false;
const future = new Date(Date.now() + 30 * 86400_000).toISOString();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), path = u.pathname, body = init.body && !String(init.body).startsWith("grant_type") ? JSON.parse(init.body) : null;
  calls.push(`${init.method || "GET"} ${path}`);
  assert.equal(u.host, "api-m.sandbox.paypal.com", "sandbox while PAYPAL_ENV=sandbox");
  const ok = (j, status = 200) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
  if (path === "/v1/oauth2/token") return ok({ access_token: "tok", expires_in: 3600 });
  if (path === "/v1/catalogs/products") return ok({ id: "PROD-1" }, 201);
  if (path === "/v1/billing/plans") return ok({ id: `P-${body.name.split(" ")[1] || "x"}-${++n}` }, 201);
  if (path === "/v1/billing/subscriptions" && init.method === "POST") {
    const id = `I-SUB${++n}XYZ`;
    subs[id] = { id, plan_id: body.plan_id, custom_id: body.custom_id, status: "APPROVAL_PENDING" };
    return ok({ ...subs[id], links: [{ rel: "approve", href: `https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=${id}` }] }, 201);
  }
  let m;
  if ((m = path.match(/^\/v1\/billing\/subscriptions\/(.+)\/cancel$/))) { subs[m[1]].status = "CANCELLED"; return new Response(null, { status: 204 }); }
  if ((m = path.match(/^\/v1\/billing\/subscriptions\/(.+)$/))) return subs[m[1]] ? ok(subs[m[1]]) : ok({ name: "RESOURCE_NOT_FOUND" }, 404);
  if (path === "/v2/checkout/orders") {
    const id = `ORDER${++n}AB`;
    orders[id] = { id, status: "CREATED", purchase_units: [{ custom_id: body.purchase_units[0].custom_id, amount: body.purchase_units[0].amount }] };
    return ok({ id, status: "PAYER_ACTION_REQUIRED", links: [{ rel: "payer-action", href: `https://www.sandbox.paypal.com/checkoutnow?token=${id}` }] }, 201);
  }
  if ((m = path.match(/^\/v2\/checkout\/orders\/([^/]+)\/capture$/))) {
    if (captureFails) return ok({ name: "UNPROCESSABLE_ENTITY" }, 422);
    const o = orders[m[1]];
    const cap = { id: `CAP-${m[1]}`, status: "COMPLETED", custom_id: o.purchase_units[0].custom_id };
    captures[cap.id] = cap;
    Object.assign(o, { status: "COMPLETED" });
    o.purchase_units[0].payments = { captures: [cap] };
    return ok(o, 201);
  }
  if ((m = path.match(/^\/v2\/checkout\/orders\/(.+)$/))) return ok(orders[m[1]]);
  if ((m = path.match(/^\/v2\/payments\/captures\/(.+)$/))) return ok(captures[m[1]]);
  if (path === "/v1/notifications/verify-webhook-signature") { assert.equal(body.webhook_id, "WH-1"); return ok({ verification_status: verifyOk ? "SUCCESS" : "FAILURE" }); }
  throw new Error(`unexpected ${path}`);
};
const hook = (evt) => paypalWebhook(new Request("https://fizz.test/api/paypal-webhook", { method: "POST", headers: { "paypal-transmission-id": "t1", "paypal-transmission-sig": "s", "paypal-auth-algo": "SHA256withRSA", "paypal-cert-url": "https://api.sandbox.paypal.com/cert", "paypal-transmission-time": new Date().toISOString() }, body: JSON.stringify(evt) }));
const U = "user_buyer", O = "user_other", origin = "https://fizz.test";

// ---------- credits: checkout → PayPal page → back → captured → credits, once ----------
let r = await paypal.checkout(U, "credits_10", { origin, back: "/pricing.html" });
assert.match(r.url, /^https:\/\/www\.sandbox\.paypal\.com\/checkoutnow\?token=ORDER/);
const orderId = new URL(r.url).searchParams.get("token");
assert.equal(orders[orderId].purchase_units[0].amount.value, "10.00");
orders[orderId].status = "APPROVED"; // the buyer approved on PayPal
await assert.rejects(paypal.confirmReturn(O, { token: orderId }), /another account/, "someone else can't claim it");
r = await paypal.confirmReturn(U, { token: orderId });
assert.equal(r.credits, 1000);
assert.equal(await billing.credits(U), 1000);
r = await paypal.confirmReturn(U, { token: orderId });
assert.equal(await billing.credits(U), 1000, "coming back twice adds nothing");
// The webhook for the same capture adds nothing either.
r = await hook({ id: "WH-EVT-1", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: captures[`CAP-${orderId}`] });
assert.equal(r.status, 200);
assert.equal(await billing.credits(U), 1000);
// A refund takes them back.
r = await hook({ id: "WH-EVT-2", event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "REF-1", links: [{ rel: "up", href: `https://api.sandbox.paypal.com/v2/payments/captures/CAP-${orderId}` }] } });
assert.equal(await billing.credits(U), 0, "refunded: credits taken back");
// A declined card.
r = await paypal.checkout(U, "credits_25", { origin, back: "/pricing.html" });
const o2 = new URL(r.url).searchParams.get("token");
orders[o2].status = "APPROVED";
captureFails = true;
await assert.rejects(paypal.confirmReturn(U, { token: o2 }), /declined/);
captureFails = false;
assert.equal(await billing.credits(U), 0);

// ---------- Pro subscription: plan created once, active → Pro everywhere ----------
r = await paypal.checkout(U, "pro", { origin, back: "/chat.html" });
assert.match(r.url, /ba_token=I-SUB/);
const subId = new URL(r.url).searchParams.get("ba_token");
await paypal.checkout(O, "pro", { origin, back: "/chat.html" });
assert.equal(calls.filter((c) => c === "POST /v1/billing/plans").length, 1, "the Pro plan is created in PayPal once");
assert.equal(calls.filter((c) => c === "POST /v1/catalogs/products").length, 1);
assert.equal(await planOf(U), "free");
Object.assign(subs[subId], { status: "ACTIVE", billing_info: { next_billing_time: future } });
await assert.rejects(paypal.confirmReturn(O, { subscriptionId: subId }), /another account/);
r = await paypal.confirmReturn(U, { subscriptionId: subId });
assert.equal(r.plan, "pro");
assert.equal(await planOf(U), "pro", "paid: Pro on the account");
// Forged webhooks are refused; genuine ones are re-read from PayPal (the body alone isn't trusted).
verifyOk = false;
r = await hook({ id: "WH-EVT-3", event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: { id: subId, status: "CANCELLED", custom_id: `${U}|pro|` } });
assert.equal(r.status, 400);
verifyOk = true;
r = await hook({ id: "WH-EVT-4", event_type: "BILLING.SUBSCRIPTION.EXPIRED", resource: { id: subId, status: "EXPIRED", custom_id: `${U}|pro|` } });
assert.equal(await planOf(U), "pro", "PayPal still says ACTIVE, so the forged-looking body changes nothing");
// Cancelled: stays Pro until the paid month ends.
subs[subId].status = "CANCELLED";
await hook({ id: "WH-EVT-5", event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: { id: subId } });
assert.equal(await planOf(U), "pro", "cancelled: keeps what was paid for");
// Expired: back to Free.
subs[subId].status = "EXPIRED";
await hook({ id: "WH-EVT-6", event_type: "BILLING.SUBSCRIPTION.EXPIRED", resource: { id: subId } });
assert.equal(await planOf(U), "free");
r = await hook({ id: "WH-EVT-6", event_type: "BILLING.SUBSCRIPTION.EXPIRED", resource: { id: subId } });
assert.deepEqual(await r.json(), { duplicate: true }, "each event is applied once");
// The monthly charge (PAYMENT.SALE.COMPLETED) renews.
subs[subId].status = "ACTIVE";
await hook({ id: "WH-EVT-7", event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "SALE-1", billing_agreement_id: subId } });
assert.equal(await planOf(U), "pro");

// ---------- business promotion through PayPal ----------
const shop = await biz.save(O, { name: "Crust Bakery", category: "Food & drink", description: "Neighbourhood bakery with croissants and cakes, open early.", city: "Haifa", phone: "+972 50 000 0000", keywords: "bakery, cakes" });
await biz.review(shop.id, "approve");
r = await paypal.checkout(O, "business", { origin, back: "/business.html", businessId: shop.id });
const bizSub = new URL(r.url).searchParams.get("ba_token");
Object.assign(subs[bizSub], { status: "ACTIVE", billing_info: { next_billing_time: future } });
await paypal.confirmReturn(O, { subscriptionId: bizSub }, { setPromotion: biz.setPromotion });
const m = await biz.match("bakery");
assert.equal(m[0]?.sponsored, true, "promoted after paying");

// ---------- one plan at a time: Pro → Supreme cancels the Pro subscription; old events never undo it ----------
await assert.rejects(paypal.checkout(U, "pro", { origin, back: "/chat.html" }), /already have Fizz Pro/, "no paying twice for the same plan");
r = await paypal.checkout(U, "supreme", { origin, back: "/chat.html" });
const supId = new URL(r.url).searchParams.get("ba_token");
Object.assign(subs[supId], { status: "ACTIVE", start_time: new Date(Date.now() + 1000).toISOString(), billing_info: { next_billing_time: future } });
await paypal.confirmReturn(U, { subscriptionId: supId });
assert.equal(await planOf(U), "supreme");
assert.equal(subs[subId].status, "CANCELLED", "the old Pro subscription was cancelled at PayPal");
await hook({ id: "WH-EVT-9", event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: { id: subId } });
assert.equal(await planOf(U), "supreme", "the old plan's cancellation doesn't touch the new one");
// Cancelling from Fizz's settings: PayPal stops renewing, Supreme stays until the paid month ends.
r = await paypal.cancel(U, {});
assert.equal(subs[supId].status, "CANCELLED");
assert.equal(await planOf(U), "supreme");
const rec = await billing.planRecord(U);
assert.equal(rec.status, "CANCELLED");
assert.equal(rec.renews, null);
await assert.rejects(paypal.cancel(O, {}), /no PayPal subscription/, "nothing to cancel for someone without one");
// After cancelling, the same plan can be bought again.
await paypal.checkout(U, "supreme", { origin, back: "/chat.html" });
// History: what was bought, newest first, each once.
const h = await paypal.history(U);
assert.ok(h.some((x) => x.kind === "credits" && x.amount === 10), "the credits purchase");
assert.ok(h.some((x) => x.kind === "subscription" && x.product === "supreme"));
assert.ok(h.some((x) => x.kind === "cancel"));
assert.equal(h.filter((x) => x.kind === "subscription" && x.product === "pro").length, 1, "each purchase is listed once");
// Business promotions are listed and can be cancelled too.
const promos = await paypal.promotions(O);
assert.equal(promos[shop.id].sub, bizSub);
await paypal.cancel(O, { businessId: shop.id }, { setPromotion: biz.setPromotion });
assert.equal(subs[bizSub].status, "CANCELLED");
assert.equal((await biz.match("bakery"))[0]?.sponsored, true, "still promoted until the paid month ends");

// ---------- daily allowance by plan, then credits ----------
const plans = await import("../../netlify/lib/plans.mjs");
assert.equal(plans.dailyLimit("free"), 50);
assert.equal(plans.dailyLimit("pro"), 500);
assert.ok(plans.dailyLimit("supreme") > plans.dailyLimit("pro"));
const { handleChat } = await import("../../netlify/lib/ai-chat-core.mjs");
const { quotaCounter } = await import("../../netlify/lib/kv.mjs");
const C = "user_chatter";
await kv.redis([["SET", `fizz:u:${C}:credits`, "3"]]);
const account = { uid: C, plan: "free", limit: 2, spend: () => billing.spendCredits(C, 2) };
const chatEnv = (n) => ({ OPENROUTER_KEY: "k" })[n];
const ask = () => handleChat(new Request("https://fizz.test/api/ai/chat", { method: "POST", headers: { origin: "https://fizz.test" }, body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) }), { env: chatEnv, ip: "1.1.1.1", bump: quotaCounter(), account });
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response("data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
assert.equal((await ask()).status, 200);
assert.equal((await ask()).status, 200);
assert.equal(await billing.credits(C), 3, "within the allowance: no credits used");
const third = await ask();
assert.equal(third.status, 200, "over the allowance: paid with credits");
assert.equal(await billing.credits(C), 1);
const fourth = await ask();
assert.equal(fourth.status, 429, "no allowance and not enough credits");
assert.match((await fourth.json()).error.message, /Upgrade to Pro or buy credits/);
assert.equal(await billing.credits(C), 1, "a refused message costs nothing");
assert.equal(await billing.usedToday(C), 4);
globalThis.fetch = realFetch;

// ---------- unconfigured ----------
delete process.env.PAYPAL_WEBHOOK_ID;
r = await hook({ id: "WH-EVT-8", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: {} });
assert.equal(r.status, 400, "no webhook id: nothing is trusted");
console.log("PayPal tests passed");
