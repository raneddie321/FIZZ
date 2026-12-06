/* Fizz DEV in the browser is part of Pro (and the plans above it). On the Free plan, Fizz DEV works in the desktop
   app and the CLI, on your own computer, paid with credits. This screen covers Fizz DEV in the browser for Free
   accounts; Fizz DEV itself is unchanged underneath. The server decides the plan (/api/status → plan) and also
   refuses the cloud sandbox to Free accounts, so this isn't only a screen. */
(function () {
  "use strict";
  const F = window.FIZZ;
  if (!F || document.documentElement.dataset.app !== "dev") return;
  const PAID = ["pro", "supreme", "teams", "enterprise"];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  const style = document.createElement("style");
  style.textContent = `
  .dev-gate { position: fixed; inset: 0; z-index: 60; overflow-y: auto; background: var(--bg); color: var(--fg); display: flex; justify-content: center; padding: 28px 16px 48px; box-sizing: border-box; }
  .dev-gate .gate { width: 100%; max-width: 920px; }
  .dev-gate .top { display: flex; align-items: center; gap: 12px; margin-bottom: 36px; }
  .dev-gate .top img { height: 34px; }
  .dev-gate .top .sp { flex: 1; }
  .dev-gate .top a.back { color: var(--muted); text-decoration: none; font-size: 14px; padding: 8px 12px; border-radius: 10px; border: 1px solid var(--border); }
  .dev-gate h1 { font-size: clamp(28px, 4.4vw, 40px); line-height: 1.15; margin: 0 0 12px; letter-spacing: -0.02em; text-align: center; }
  .dev-gate .lead { color: var(--muted); text-align: center; font-size: 17px; max-width: 620px; margin: 0 auto 34px; }
  .dev-gate .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
  .dev-gate .card { background: var(--card); border: 1px solid var(--border); border-radius: 20px; padding: 22px; display: flex; flex-direction: column; gap: 10px; }
  .dev-gate .card.pro { border: 2px solid #1EBFF0; box-shadow: 0 10px 30px rgba(30,191,240,.12); }
  .dev-gate .tag { align-self: flex-start; font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; padding: 4px 10px; border-radius: 999px; background: var(--surface-2); color: var(--muted); }
  .dev-gate .card.pro .tag { background: rgba(30,191,240,.15); color: #0f8fb8; }
  .dev-gate h2 { font-size: 20px; margin: 4px 0 0; }
  .dev-gate .card p { color: var(--muted); margin: 0; font-size: 14.5px; }
  .dev-gate ul { margin: 4px 0 8px; padding-left: 18px; font-size: 14.5px; display: grid; gap: 6px; }
  .dev-gate .sp2 { flex: 1; }
  .dev-gate .go { display: inline-flex; justify-content: center; align-items: center; gap: 8px; padding: 12px 18px; border-radius: 14px; font-weight: 600; font-size: 15px; text-decoration: none; border: 1px solid var(--border); color: var(--fg); background: transparent; cursor: pointer; }
  .dev-gate .go.main { background: #d97757; border-color: #d97757; color: #fff; }
  .dev-gate .go[aria-disabled="true"] { opacity: .55; cursor: default; }
  .dev-gate .note { text-align: center; color: var(--muted); font-size: 13.5px; margin-top: 26px; }
  .dev-gate .note a { color: inherit; }
  .dev-gate .credits { margin-top: 22px; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 16px 18px; font-size: 14px; color: var(--muted); }
  .dev-gate .credits b { color: var(--fg); }`;
  document.head.appendChild(style);

  function show(plan) {
    if (document.querySelector(".dev-gate")) return;
    const signedIn = Boolean(F.auth?.rid?.());
    const el = document.createElement("div");
    el.className = "dev-gate";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Fizz DEV plans");
    el.innerHTML = `<div class="gate">
      <div class="top"><img src="assets/logo-fizz-dev.png" alt="Fizz DEV" /><span class="sp"></span><a class="back" href="chat.html">← Back to Fizz</a></div>
      <h1>Fizz DEV in the browser is part of Pro</h1>
      <p class="lead">On the Free plan you build with Fizz DEV on your own computer — in the Fizz desktop app or the Fizz CLI, paying only for what you use with credits. Fizz chat stays free everywhere.</p>
      <div class="cards">
        <div class="card pro">
          <span class="tag">Pro and up</span>
          <h2>Fizz DEV everywhere</h2>
          <p>Here in the browser, in the cloud and on every device.</p>
          <ul><li>Fizz DEV in the browser, the app and the cloud sandbox</li><li>Tasks keep running when you close the page</li><li>Every Fizz model, plus the top models from each lab</li><li>Bring your own key, or top up credits when your allowance runs out</li></ul>
          <span class="sp2"></span>
          <a class="go main" href="pricing.html" data-checkout="pro">Upgrade to Pro</a>
        </div>
        <div class="card">
          <span class="tag">Free</span>
          <h2>Fizz desktop app</h2>
          <p>Fizz DEV on your computer: your files stay local, and you pay with credits or your own key.</p>
          <ul><li>Local projects and terminal</li><li>Credits or bring your own key</li><li>Models running on your computer, too</li></ul>
          <span class="sp2"></span>
          <a class="go" aria-disabled="true" title="Coming soon">Download — coming soon</a>
        </div>
        <div class="card">
          <span class="tag">Free</span>
          <h2>Fizz CLI</h2>
          <p>Fizz DEV in your terminal, working on the folder you're in.</p>
          <ul><li>Works in any project folder</li><li>Credits or bring your own key</li><li>Local models, too</li></ul>
          <span class="sp2"></span>
          <a class="go" aria-disabled="true" title="Coming soon">Install — coming soon</a>
        </div>
      </div>
      <div class="credits"><b>Credits</b> — top up from $10 and use them for Fizz DEV in the desktop app and the CLI. Each message uses credits by model: lighter models use fewer. Credits last 12 months.</div>
      <p class="note">${signedIn ? `Signed in${plan ? ` · ${esc(plan[0].toUpperCase() + plan.slice(1))} plan` : ""}. ` : `<a href="${esc(F.auth.url("signin"))}">Sign in</a> if you already have Pro. `}Your projects are safe: they sync to every device, and open here as soon as you're on Pro.</p>
    </div>`;
    document.body.appendChild(el);
    document.documentElement.style.overflow = "hidden";
  }
  function hide() { document.querySelector(".dev-gate")?.remove(); document.documentElement.style.overflow = ""; }

  async function check() {
    const st = await F.serverStatus(true).catch(() => null);
    const plan = st?.plan || "free";
    if (st && st.server === false) return; // no Fizz server (local preview): nothing to decide
    if (PAID.includes(plan)) hide(); else show(plan);
  }
  // Show it as soon as the page exists (no flash of Fizz DEV), then ask the server.
  const start = () => { show(null); check(); };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start, { once: true });
  document.addEventListener("fizz:account", check);
  F.devGate = { check };
})();
