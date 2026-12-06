/* Fizz for Business (business.html): add and edit your businesses, see their status and how many people saw and
   opened them, promote one (Stripe), and — for Fizz's team (FIZZ_ADMINS) — approve new listings. */
(function () {
  "use strict";
  const F = window.FIZZ;
  const root = document.getElementById("biz-app");
  if (!F || !root) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let state = { businesses: [], categories: [], admin: false, pending: [], editing: null, error: "" };

  async function api(action, body, extra = "") {
    const t = await F.rid?.token?.().catch(() => null);
    const res = await fetch(`/api/business?action=${action}${extra}`, { method: body ? "POST" : "GET", credentials: "same-origin", headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error?.message || `Error ${res.status}`), { status: res.status });
    return j;
  }

  const STATUS = { pending: "Waiting for review", approved: "Live on Fizz", rejected: "Not approved" };
  function card(b) {
    const promo = b.promoted ? `<span class="biz-status sponsored">Promoted until ${new Date(b.promotedUntil).toLocaleDateString()}</span>` : "";
    return `<div class="biz-box"><div class="biz-row"><div class="grow"><h3>${esc(b.name)}</h3><span class="muted">${esc([b.category, b.city].filter(Boolean).join(" · "))}</span></div>
      <span class="biz-status ${esc(b.status)}">${STATUS[b.status] || esc(b.status)}</span>${promo}</div>
      <p style="margin:10px 0">${esc(b.description)}</p>${b.status === "rejected" && b.note ? `<p class="muted">Why: ${esc(b.note)}</p>` : ""}
      <div class="biz-row"><div class="biz-stats grow"><span><b>${b.stats?.views || 0}</b> saw it</span><span><b>${b.stats?.clicks || 0}</b> opened it</span></div>
      <button class="btn btn-outline btn-sm" data-edit="${esc(b.id)}">Edit</button>
      ${b.status === "approved" && !b.promoted ? `<button class="btn btn-sm" data-checkout="business" data-business="${esc(b.id)}">Promote</button>` : ""}
      ${b.promoted ? `<button class="btn btn-outline btn-sm" data-portal>Manage promotion</button>` : ""}
      <button class="btn btn-ghost btn-sm" data-delete="${esc(b.id)}">Delete</button></div></div>`;
  }
  function form(b = {}) {
    const cat = (c) => `<option${b.category === c ? " selected" : ""}>${esc(c)}</option>`;
    const v = (k) => esc(Array.isArray(b[k]) ? b[k].join(", ") : b[k] || "");
    return `<form class="biz-box" id="biz-form"><h3>${b.id ? "Edit your business" : "Add your business"}</h3><p class="muted">Fizz's team checks every listing (and every change) before it shows.</p>
      <div class="biz-form">
        <label>Business name<input name="name" required maxlength="80" value="${v("name")}" placeholder="Sourdough &amp; Co" /></label>
        <label>Category<select name="category">${state.categories.map(cat).join("")}</select></label>
        <label class="wide">What you do<textarea name="description" required maxlength="500" placeholder="Fresh sourdough bread and pastries, baked every morning in Florentin.">${v("description")}</textarea></label>
        <label>City<input name="city" maxlength="60" value="${v("city")}" placeholder="Tel Aviv" /></label>
        <label>Address<input name="address" maxlength="120" value="${v("address")}" /></label>
        <label>Website<input name="website" type="url" maxlength="200" value="${v("website")}" placeholder="https://" /></label>
        <label>Phone<input name="phone" maxlength="30" value="${v("phone")}" /></label>
        <label>Opening hours<input name="hours" maxlength="120" value="${v("hours")}" placeholder="Sun–Thu 7:00–19:00" /></label>
        <label>Logo (image address)<input name="logo" type="url" maxlength="300" value="${v("logo")}" placeholder="https://" /></label>
        <label class="wide">Words people use for what you do (comma-separated)<input name="keywords" maxlength="400" value="${v("keywords")}" placeholder="bakery, bread, מאפייה, לחם" /></label>
      </div>
      ${state.error ? `<p style="color:#c0392b">${esc(state.error)}</p>` : ""}
      <div class="biz-row" style="margin-top:14px"><button class="btn">${b.id ? "Save and send for review" : "Send for review"}</button>${b.id || state.businesses.length ? '<button type="button" class="btn btn-ghost" data-cancel>Cancel</button>' : ""}</div></form>`;
  }
  function review(b) {
    return `<div class="biz-box"><div class="biz-row"><div class="grow"><h3>${esc(b.name)}</h3><span class="muted">${esc([b.category, b.city, b.website, b.phone].filter(Boolean).join(" · "))}</span></div></div>
      <p>${esc(b.description)}</p><p class="muted">Keywords: ${esc((b.keywords || []).join(", "))}</p>
      <div class="biz-row"><button class="btn btn-sm" data-approve="${esc(b.id)}">Approve</button><button class="btn btn-outline btn-sm" data-reject="${esc(b.id)}">Reject</button></div></div>`;
  }
  function render() {
    if (!F.auth?.rid?.()) {
      root.innerHTML = `<div class="biz-box"><h3>Sign in to add your business</h3><p class="muted">Use your RanEddie ID — the same account as Fizz.</p><a class="btn" href="${esc(F.auth.url("signin"))}">Sign in with RanEddie ID</a></div>`;
      return;
    }
    const showForm = state.editing || !state.businesses.length;
    root.innerHTML = [
      showForm ? form(state.editing === "new" ? {} : state.businesses.find((b) => b.id === state.editing) || {}) : `<div class="biz-row"><h2 class="h3 grow" style="margin:0">Your businesses</h2><button class="btn" data-new>Add a business</button></div>`,
      ...state.businesses.map(card),
      state.admin ? `<h2 class="h3" style="margin:12px 0 0">Waiting for review (${state.pending.length})</h2>${state.pending.map(review).join("") || '<p class="muted">Nothing to review.</p>'}` : "",
    ].join("");
  }
  F.business = { reload: () => load() };
  async function load() {
    try {
      const r = await api("mine");
      Object.assign(state, { businesses: r.businesses, categories: r.categories, admin: r.admin });
      if (r.admin) state.pending = (await api("pending")).businesses;
    } catch (e) {
      if (e.status === 401) { F.auth.setRid?.(null); }
      root.innerHTML = `<div class="biz-box"><h3>Fizz for Business isn't available yet</h3><p class="muted">${esc(e.status === 503 ? "It turns on together with Fizz's cloud storage. Check back soon." : e.message)}</p></div>`;
      return;
    }
    render();
  }

  root.addEventListener("submit", async (e) => {
    if (e.target.id !== "biz-form") return;
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (state.editing && state.editing !== "new") d.id = state.editing;
    try { await api("save", d); state.editing = null; state.error = ""; await load(); F.toast?.("Sent for review. It shows on Fizz once it's approved."); }
    catch (err) { state.error = err.message; render(); }
  });
  root.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.new !== undefined) { state.editing = "new"; render(); }
    if (t.dataset.cancel !== undefined) { state.editing = null; state.error = ""; render(); }
    if (t.dataset.edit) { state.editing = t.dataset.edit; render(); }
    if (t.dataset.delete && confirm("Delete this business from Fizz?")) { await api("delete", {}, `&id=${encodeURIComponent(t.dataset.delete)}`).catch((err) => alert(err.message)); load(); }
    if (t.dataset.approve || t.dataset.reject) {
      const note = t.dataset.reject ? prompt("Why isn't it approved? (the owner sees this)") || "" : "";
      await api("review", { id: t.dataset.approve || t.dataset.reject, decision: t.dataset.approve ? "approve" : "reject", note }).catch((err) => alert(err.message));
      load();
    }
  });
  const start = async () => { try { await F.rid?.reconcile?.(); } catch {} ; load(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
