// Payments (Stripe webhooks → plan, credits, promotion) and Fizz for Business (review, matching, sponsored, stats),
// against the in-memory store with Stripe's signature computed as Stripe does.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret";
const kv = await import("../../netlify/lib/kv.mjs");
kv.resetMemoryStore();
const billing = await import("../../netlify/lib/billing.mjs");
const biz = await import("../../netlify/lib/business.mjs");
const { planOf } = await import("../../netlify/lib/plans.mjs");
const { stripeWebhook } = await import("../../netlify/functions/commerce.mjs");

const sign = (raw, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac("sha256", "whsec_test_secret").update(`${t}.${raw}`).digest("hex")}`;
const hook = (evt, sig) => { const raw = JSON.stringify(evt); return stripeWebhook(new Request("https://fizz.test/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": sig ?? sign(raw) }, body: raw })); };
const U = "user_buyer";

// ---------- signatures ----------
assert.ok(billing.verifyWebhook("{}", sign("{}")));
assert.ok(!billing.verifyWebhook("{}", sign("{x}")), "the body must match");
assert.ok(!billing.verifyWebhook("{}", sign("{}", Math.floor(Date.now() / 1000) - 3600)), "old signatures are refused");
let r = await hook({ id: "evt_fake", type: "checkout.session.completed", data: { object: {} } }, "t=1,v1=bad");
assert.equal(r.status, 400, "a forged webhook is refused");

// ---------- a Pro subscription → Pro everywhere, until it ends ----------
assert.equal(await planOf(U), "free");
const periodEnd = Math.floor(Date.now() / 1000) + 30 * 86400;
r = await hook({ id: "evt_1", type: "checkout.session.completed", data: { object: { client_reference_id: U, customer: "cus_1", mode: "subscription", payment_status: "paid", metadata: { uid: U, product: "pro" } } } });
assert.equal(r.status, 200);
r = await hook({ id: "evt_2", type: "customer.subscription.created", data: { object: { id: "sub_1", status: "active", current_period_end: periodEnd, metadata: { uid: U, product: "pro" } } } });
assert.equal(r.status, 200);
assert.equal(await planOf(U), "pro", "paid: Pro on the account");
r = await hook({ id: "evt_2", type: "customer.subscription.created", data: { object: { id: "sub_1", status: "active", current_period_end: periodEnd, metadata: { uid: U, product: "pro" } } } });
assert.deepEqual(await r.json(), { duplicate: true }, "each event is applied once");
await hook({ id: "evt_3", type: "customer.subscription.deleted", data: { object: { id: "sub_1", status: "canceled", metadata: { uid: U, product: "pro" } } } });
assert.equal(await planOf(U), "free", "cancelled: back to Free");

// ---------- credits ----------
await hook({ id: "evt_4", type: "checkout.session.completed", data: { object: { client_reference_id: U, customer: "cus_1", mode: "payment", payment_status: "paid", metadata: { uid: U, product: "credits_10" } } } });
await hook({ id: "evt_5", type: "checkout.session.completed", data: { object: { client_reference_id: U, mode: "payment", payment_status: "paid", metadata: { uid: U, product: "credits_25" } } } });
assert.equal(await billing.credits(U), 3700);
await hook({ id: "evt_6", type: "checkout.session.completed", data: { object: { client_reference_id: U, mode: "payment", payment_status: "unpaid", metadata: { uid: U, product: "credits_50" } } } });
assert.equal(await billing.credits(U), 3700, "unpaid sessions add nothing");

// ---------- Fizz for Business ----------
await assert.rejects(biz.save(U, { name: "X", description: "short" }), /name|Describe/);
await assert.rejects(biz.save(U, { name: "Sourdough & Co", description: "Fresh sourdough bread baked every morning in Tel Aviv.", website: "http://insecure" }), /https/);
const bakery = await biz.save(U, { name: "Sourdough & Co", category: "Food & drink", description: "Fresh sourdough bread and pastries baked every morning in Florentin.", city: "Tel Aviv", website: "https://sourdough.example", keywords: "bakery, bread, מאפייה, לחם" });
assert.equal(bakery.status, "pending");
assert.deepEqual(await biz.match("best bakery in Tel Aviv"), [], "not shown before review");
await biz.review(bakery.id, "approve");
const other = await biz.save("user_other", { name: "Crust Bakery", category: "Food & drink", description: "Neighbourhood bakery with croissants and cakes, open early.", city: "Haifa", phone: "+972 50 000 0000", keywords: "bakery, cakes" });
await biz.review(other.id, "approve");
const plumber = await biz.save("user_other", { name: "Fix-It Plumbing", category: "Home services", description: "Plumbing repairs and installations, 24/7 emergencies.", city: "Tel Aviv", phone: "+972 50 111 1111", keywords: "plumber, plumbing" });
await biz.review(plumber.id, "approve");
let m = await biz.match("Can you recommend a good bakery in Tel Aviv?");
assert.deepEqual(m.map((x) => x.name), ["Sourdough & Co", "Crust Bakery"], "the bakery in the asked city first; no plumber");
assert.ok(m.every((x) => !x.sponsored));
m = await biz.match("תמליץ לי על מאפייה טובה");
assert.equal(m[0]?.name, "Sourdough & Co", "Hebrew works too");
assert.deepEqual(await biz.match("what is the capital of France"), [], "nothing for unrelated questions");
// Promotion through Stripe: first, marked sponsored — for Free accounts only.
await hook({ id: "evt_7", type: "customer.subscription.created", data: { object: { id: "sub_b", status: "active", current_period_end: periodEnd, metadata: { uid: "user_other", product: "business", businessId: other.id } } } });
m = await biz.match("bakery in Tel Aviv");
assert.equal(m[0].name, "Crust Bakery");
assert.equal(m[0].sponsored, true);
m = await biz.match("bakery in Tel Aviv", { ads: false });
assert.equal(m[0].name, "Sourdough & Co", "paid plans see no sponsored order");
assert.ok(!m.some((x) => x.sponsored));
// Someone else's business can't be promoted with your payment.
await hook({ id: "evt_8", type: "customer.subscription.created", data: { object: { id: "sub_x", status: "active", current_period_end: periodEnd, metadata: { uid: U, product: "business", businessId: plumber.id } } } });
assert.ok(!(await biz.match("plumber")).some((x) => x.sponsored));
// Stats: views and clicks, never the question.
await biz.click(bakery.id);
const mineNow = await biz.mine(U);
assert.ok(mineNow[0].stats.views >= 3 && mineNow[0].stats.clicks === 1);
assert.ok(!JSON.stringify(mineNow).includes("Tel Aviv?"), "a business never sees what people asked");
// Changing a listing sends it back to review.
const edited = await biz.save(U, { ...bakery, description: "Fresh sourdough bread, pastries and coffee every morning in Florentin." });
assert.equal(edited.status, "pending");
await assert.rejects(biz.save("user_other", { ...bakery, name: "Mine now" }), /Not found/, "only the owner can change it");
console.log("Commerce tests passed");
