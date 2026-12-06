/* Fizz payments in the browser: Stripe Checkout for plans, credits and business promotion, and the billing portal.
   Any element with data-checkout="pro|supreme|credits_10|credits_25|credits_50" (and data-business="id" for a
   promotion) starts a purchase; data-portal opens "Manage subscription". What's bought is saved on the RanEddie ID
   account, so it's there in every Fizz app. */
(function () {
  "use strict";
  const F = window.FIZZ;
  if (!F) return;
  async function call(action, body) {
    const t = await F.rid?.token?.().catch(() => null);
    const res = await fetch(`/api/billing?action=${action}`, { method: body ? "POST" : "GET", credentials: "same-origin", headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error?.message || `Error ${res.status}`), { status: res.status });
    return j;
  }
  const signInFirst = () => { location.href = F.auth.url("signin"); };
  async function checkout(product, { businessId = "" } = {}) {
    if (!F.auth?.rid?.()) return signInFirst();
    const r = await call("checkout", { product, businessId, email: F.auth.rid()?.email || "" });
    location.href = r.url;
  }
  async function portal() {
    if (!F.auth?.rid?.()) return signInFirst();
    const r = await call("portal", {});
    location.href = r.url;
  }
  const say = (text) => (F.toast ? F.toast(text) : alert(text));
  document.addEventListener("click", async (e) => {
    const buy = e.target.closest?.("[data-checkout]");
    const manage = e.target.closest?.("[data-portal]");
    if (!buy && !manage) return;
    e.preventDefault();
    const el = buy || manage;
    if (el.dataset.busy) return;
    el.dataset.busy = "1";
    const label = el.textContent;
    el.textContent = "Opening…";
    try { if (buy) await checkout(buy.dataset.checkout, { businessId: buy.dataset.business || "" }); else await portal(); }
    catch (err) { say(err.status === 503 ? "Payments are coming soon." : err.message); el.textContent = label; }
    finally { delete el.dataset.busy; }
  });
  /** Fills [data-price="pro"] etc. with prices from Stripe. */
  async function showPrices() {
    const els = document.querySelectorAll("[data-price]");
    if (!els.length) return;
    try {
      const r = await call("prices");
      for (const el of els) {
        const p = r.prices?.[el.dataset.price];
        if (!p) continue;
        const money = new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency, maximumFractionDigits: p.amount % 1 ? 2 : 0 }).format(p.amount);
        el.textContent = p.interval ? `${money} / ${p.interval}` : money;
        el.classList.remove("soon");
      }
    } catch {}
  }
  F.billing = { checkout, portal, me: () => call("me"), showPrices };
  const ready = () => {
    showPrices();
    const q = new URLSearchParams(location.search);
    if (q.get("paid")) say(q.get("paid").startsWith("credits") ? "Thanks! Your credits were added to your account." : "Thanks! Your plan is active on every Fizz app.");
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready); else ready();
})();
