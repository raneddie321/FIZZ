/* Fizz for Business in Fizz's answers: after an answer, Fizz looks for approved businesses that do what was asked
   about and shows up to 3 cards under it. A promoted business is marked "Sponsored" (Free accounts only). Fizz's
   answer itself never changes; the business only learns that its card was seen or opened. */
(function () {
  "use strict";
  const F = window.FIZZ;
  if (!F) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const style = document.createElement("style");
  style.textContent = `
  .biz-cards { margin-top: 14px; display: grid; gap: 8px; }
  .biz-cards .biz-head { font-size: 12px; color: var(--muted); letter-spacing: .02em; }
  .biz-card { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border: 1px solid var(--border); border-radius: 14px; background: var(--card); text-decoration: none; color: var(--fg); }
  .biz-card:hover { border-color: var(--input); }
  .biz-card .biz-logo { width: 40px; height: 40px; border-radius: 10px; flex: none; object-fit: cover; background: var(--surface-2); display: grid; place-items: center; font-weight: 700; color: var(--muted); }
  .biz-card b { display: block; font-size: 14.5px; }
  .biz-card small { display: block; color: var(--muted); font-size: 12.5px; margin-top: 2px; }
  .biz-card p { margin: 4px 0 0; font-size: 13.5px; color: var(--fg); opacity: .85; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .biz-card .biz-tag { margin-left: auto; flex: none; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--surface-2); color: var(--muted); }`;
  document.head.appendChild(style);

  /** Looks for businesses for a question; resolves to the cards (stored on the reply as `businesses`). */
  async function find(question) {
    if (!question || question.length < 6 || F.serverStatusCached?.()?.business === false) return [];
    try {
      const t = await F.rid?.token?.().catch(() => null);
      const res = await fetch(`/api/business?action=match&q=${encodeURIComponent(question.slice(0, 400))}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
      if (!res.ok) return [];
      return (await res.json()).results || [];
    } catch { return []; }
  }
  function html(m) {
    const list = m.businesses || [];
    if (!list.length) return "";
    const card = (b) => `<a class="biz-card" href="${esc(b.website || (b.phone ? `tel:${b.phone.replace(/[^\d+]/g, "")}` : "#"))}" target="_blank" rel="noopener sponsored" data-biz="${esc(b.id)}">
      ${b.logo ? `<img class="biz-logo" src="${esc(b.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : `<span class="biz-logo">${esc(b.name.slice(0, 1))}</span>`}
      <span style="min-width:0"><b>${esc(b.name)}</b><small>${esc([b.category, b.city].filter(Boolean).join(" · "))}${b.phone ? ` · ${esc(b.phone)}` : ""}</small><p>${esc(b.description)}</p></span>
      ${b.sponsored ? '<span class="biz-tag">Sponsored</span>' : ""}</a>`;
    return `<div class="biz-cards"><span class="biz-head">Businesses on Fizz</span>${list.map(card).join("")}</div>`;
  }
  // Opening a card counts a click (the link opens as usual).
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("[data-biz]");
    if (a) fetch(`/api/business?action=click&id=${encodeURIComponent(a.dataset.biz)}`, { method: "POST", credentials: "same-origin" }).catch(() => {});
  });
  F.bizCards = { find, html };
})();
