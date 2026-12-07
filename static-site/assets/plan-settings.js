/* Settings → Plan: the account's plan, renewal, today's usage, credits, purchases and promotions, with upgrade,
   buy credits and cancel. Everything comes from /api/billing?action=me and is the same in every Fizz app. */
(function () {
  "use strict";
  const F = window.FIZZ;
  if (!F) return;
  const esc = F.esc;
  const PLANS = [
    { id: "free", name: "Free", blurb: "Fizz chat with Fizz's own models" },
    { id: "pro", name: "Pro", blurb: "Fizz DEV in the browser, every model, more messages" },
    { id: "supreme", name: "Supreme", blurb: "Everything in Pro with much more usage" },
  ];
  const RANK = { free: 0, pro: 1, supreme: 2, teams: 3, enterprise: 4 };
  const date = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
  const money = (n, cur = "USD") => (n == null ? "" : new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n));
  const num = (n) => new Intl.NumberFormat().format(n);

  function statusLine(m) {
    const s = m.subscription;
    if (m.granted) return `Your ${esc(m.planName)} plan was set up by Fizz's team.`;
    if (!s) return m.plan === "free" ? "You're on the Free plan." : "";
    if (s.status === "CANCELLED") return `Cancelled · stays active until <b>${date(s.until)}</b>. You won't be charged again.`;
    if (s.status === "SUSPENDED") return `PayPal couldn't take the last payment. Update your payment method on PayPal to keep ${esc(m.planName)}.`;
    return `${s.amount ? `${money(s.amount)} / month · ` : ""}Renews on <b>${date(s.renews || s.until)}</b>`;
  }

  function render(box, m) {
    const s = m.subscription;
    const pct = Math.min(100, Math.round((m.usage.used / Math.max(1, m.usage.limit)) * 100));
    const extra = Math.floor(m.credits / Math.max(1, m.creditsPerMessage));
    const price = (id) => (m.prices?.[id] ? money(m.prices[id].amount, m.prices[id].currency) : "");
    const canCancel = s && s.provider === "paypal" && s.status === "ACTIVE";
    const planCards = PLANS.map((p) => {
      const current = p.id === m.plan;
      const lower = RANK[p.id] < RANK[m.plan];
      let action = "";
      if (current) action = `<span class="badge badge-primary">Current plan</span>`;
      else if (p.id === "free") action = canCancel ? `<span class="muted-sm">Cancel to go back to Free</span>` : "";
      else if (lower) action = `<button type="button" class="btn btn-outline btn-sm" data-checkout="${p.id}">Switch to ${p.name}</button>`;
      else action = `<button type="button" class="btn btn-sm" data-checkout="${p.id}">Upgrade to ${p.name}</button>`;
      return `<div class="pl-card${current ? " on" : ""}"><div class="pl-card-top"><b>${p.name}</b><span class="muted-sm">${p.id === "free" ? "Free" : price(p.id) ? `${price(p.id)} / month` : ""}</span></div><p class="muted-sm">${p.blurb}</p><div class="pl-card-act">${action}</div></div>`;
    }).join("");
    const packs = [["credits_10", "1,000"], ["credits_25", "2,700"], ["credits_50", "5,800"]].map(([id, n]) =>
      `<button type="button" class="pl-pack" data-checkout="${id}"><b>${n}</b><span>credits</span><em>${price(id) || "Buy"}</em></button>`).join("");
    const promos = (m.promotions || []).map((p) => `<div class="pl-row"><div><b>${esc(p.name)}</b><div class="muted-sm">${p.status === "ACTIVE" ? `Promoted · renews ${date(p.renews || p.until)}` : `Cancelled · promoted until ${date(p.until)}`}</div></div>${p.status === "ACTIVE" ? `<button type="button" class="btn btn-ghost btn-sm" data-cancel-promo="${esc(p.businessId)}">Cancel</button>` : ""}</div>`).join("");
    const hist = (m.history || []).map((h) => `<div class="pl-row"><div><b>${esc(h.name || h.product)}</b><div class="muted-sm">${date(h.at)}</div></div><span>${h.amount ? money(h.amount, h.currency) : ""}</span></div>`).join("");
    box.innerHTML = `
      <section class="pl-hero">
        <div class="pl-hero-main"><span class="settings-kicker">Your plan</span><h3>Fizz ${esc(m.planName)}</h3><p>${statusLine(m)}</p></div>
        <div class="pl-hero-act">
          ${canCancel ? `<button type="button" class="btn btn-outline btn-sm" data-cancel-plan>Cancel subscription</button>` : ""}
          ${s && s.provider === "paypal" && m.manageUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(m.manageUrl)}" target="_blank" rel="noopener">Payment method on PayPal</a>` : ""}
          ${s && s.provider === "stripe" ? `<button type="button" class="btn btn-outline btn-sm" data-portal>Manage on Stripe</button>` : ""}
        </div>
      </section>
      <section class="pl-sec"><div class="pl-sec-h"><h4>Today's Fizz AI messages</h4><span class="muted-sm">Resets at ${esc(m.usage.resets)}</span></div>
        <div class="pl-meter" role="progressbar" aria-valuemin="0" aria-valuemax="${m.usage.limit}" aria-valuenow="${m.usage.used}"><span style="width:${pct}%"></span></div>
        <p class="muted-sm">${num(m.usage.used)} of ${num(m.usage.limit)} used${m.usage.used >= m.usage.limit ? (extra ? " · now using credits" : " · buy credits or upgrade to keep going") : ""}. Your own API keys in Settings → AI don't count.</p></section>
      <section class="pl-sec"><div class="pl-sec-h"><h4>Credits</h4><b>${num(m.credits)}</b></div>
        <p class="muted-sm">Used after your daily messages run out — ${m.creditsPerMessage} credits a message (about ${num(extra)} more messages). Credits don't expire while your account is open.</p>
        <div class="pl-packs">${packs}</div></section>
      <section class="pl-sec"><div class="pl-sec-h"><h4>${m.plan === "free" ? "Upgrade" : "Plans"}</h4></div><div class="pl-cards">${planCards}</div>
        <p class="muted-sm">Teams and Enterprise: <a href="contact.html" target="_blank" rel="noopener">talk to us</a>. Changing plan cancels the old one, so you never pay twice.</p></section>
      ${promos ? `<section class="pl-sec"><div class="pl-sec-h"><h4>Business promotions</h4><a class="muted-sm" href="business.html" target="_blank" rel="noopener">Fizz for Business</a></div>${promos}</section>` : ""}
      <section class="pl-sec"><div class="pl-sec-h"><h4>Purchase history</h4></div>${hist || '<p class="muted-sm">No purchases yet.</p>'}</section>
      <p class="muted-sm">Payments are handled by PayPal — Fizz never sees your card. <a href="terms.html" target="_blank" rel="noopener">Terms</a> · <a href="refunds.html" target="_blank" rel="noopener">Refund Policy</a></p>
      <p class="err pl-err" role="alert"></p>`;
  }

  async function load(box) {
    if (!F.auth?.rid?.()) {
      box.innerHTML = `<div class="pl-empty"><h3>Sign in to see your plan</h3><p class="muted-sm">Your plan and credits are saved on your RanEddie ID, so they work in every Fizz app.</p><a class="btn" href="${esc(F.auth.url("signin"))}">Sign in</a></div>`;
      return;
    }
    box.innerHTML = `<div class="pl-empty"><p class="muted-sm">Loading your plan…</p></div>`;
    try { render(box, await F.billing.me()); }
    catch (e) {
      box.innerHTML = `<div class="pl-empty"><h3>Plans aren't available right now</h3><p class="muted-sm">${esc(e.status === 503 ? "Payments are being set up. Check back soon." : e.message)}</p><button type="button" class="btn btn-outline btn-sm" data-plan-retry>Try again</button></div>`;
    }
  }

  function mount(box) {
    if (!box.dataset.bound) {
      box.dataset.bound = "1";
      box.addEventListener("click", async (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if (t.hasAttribute("data-plan-retry")) return load(box);
        const promo = t.dataset.cancelPromo;
        if (!t.hasAttribute("data-cancel-plan") && !promo) return;
        e.preventDefault();
        const what = promo ? "this business promotion" : "your subscription";
        if (!confirm(`Cancel ${what}? It stays active until the end of the period you paid for, and you won't be charged again.`)) return;
        t.disabled = true;
        t.textContent = "Cancelling…";
        try { render(box, await F.billing.cancel(promo || "")); F.toast?.("Cancelled. You keep it until the end of the paid period."); }
        catch (err) { t.disabled = false; t.textContent = "Cancel"; const el = box.querySelector(".pl-err"); if (el) el.textContent = err.message; }
      });
    }
    return load(box);
  }
  F.planSettings = { mount };
})();
