/* Cloud sync v2 (docs/sync.md): Fizz chats, Fizz DEV projects and settings follow the user's RanEddie ID to every
   device — other browsers and the Fizz app. The server (/api/data) is the source of truth; this browser keeps its copy
   (localStorage / IndexedDB) to work offline and catches up: it asks for changes every 5 seconds while the page is
   visible, on return to the tab, and pushes its own changes a few seconds after each save.
   Only text is synced; binary files (PDFs, images…) stay in the browser that made them. Keys are never synced. */
(function () {
  "use strict";
  const F = window.FIZZ;
  if (!F) return;
  const S = () => F.syncCore;
  let user = null, data = null, busy = false, again = false, timer = null, poller = null, disabled = false, warned = {};
  const metaKey = () => `fizz.sync2.${user.rid.id}`;
  // { cursor, items: { id: { v, hash, baseFiles? } } } — what this browser last agreed with the server on.
  const loadMeta = () => F.store.get(metaKey(), { cursor: 0, items: {} });
  const saveMeta = (m) => F.store.set(metaKey(), m);

  // Settings that may follow the user: choices, never keys or tokens.
  const SETTINGS = ["provider", "model", "style", "instructions", "openrouterModel", "geminiModel", "groqModel", "zaiModel", "requestyModel", "deepseekModel", "cerebrasModel", "togetherModel", "customOpenAIModel", "devMode", "agentSteps", "autoVerify", "aiReview", "cloudRun", "contextWindow", "notify", "reviewChanges", "temperature"];

  const cleanProject = (p) => ({ ...p, history: [], files: Object.fromEntries(Object.entries(p.files || {}).filter(([, v]) => typeof v === "string" && !F.blobs?.isBlob(v))) });
  const cleanChat = (c) => ({ ...c, messages: (c.messages || []).map((m) => (m.attachments?.length ? { ...m, attachments: m.attachments.map((a) => (a.type === "text" && (a.text || "").length < 60000 ? a : { type: a.type, name: a.name, mime: a.mime })) } : m)) });
  const settingsOf = () => {
    const s = data.settings || {};
    const out = Object.fromEntries(SETTINGS.filter((k) => s[k] !== undefined && s[k] !== "").map((k) => [k, s[k]]));
    try { out.theme = F.theme.get(); } catch {}
    out._at = F.store.get(`fizz.sync2.settingsAt.${user.rid.id}`, {});
    return out;
  };
  const busyItem = (msgs) => (msgs || []).some((m) => m.pending || m.verifying);

  /** What this browser has, as sync items: id → { kind, name, data, hash }. */
  function localItems() {
    const out = {};
    for (const p of data.projects || []) {
      if ((p.chats || []).some((c) => busyItem(c.messages))) continue; // a task is running here: sync it when it's done
      const d = cleanProject(p);
      out[`p-${p.id}`] = { kind: "project", name: p.name, data: d, hash: S().textHash(JSON.stringify(d)) };
    }
    for (const c of data.conversations || []) {
      if (busyItem(c.messages) || !(c.messages || []).length) continue;
      const d = cleanChat(c);
      out[`c-${c.id}`] = { kind: "chat", name: c.title || "Chat", data: d, hash: S().textHash(JSON.stringify(d)) };
    }
    const st = settingsOf();
    out.settings = { kind: "settings", name: "Settings", data: st, hash: S().textHash(JSON.stringify({ ...st, _at: undefined })) };
    return out;
  }

  /** Puts a server copy into this browser's data (in place, so open screens keep their objects). */
  function apply(id, remote) {
    if (id === "settings") {
      for (const k of SETTINGS) if (remote[k] !== undefined) data.settings[k] = remote[k];
      if (remote.theme) try { F.theme.set(remote.theme); } catch {}
      F.store.set(`fizz.sync2.settingsAt.${user.rid.id}`, remote._at || {});
      return;
    }
    if (id.startsWith("c-")) {
      data.conversations ||= [];
      const c = data.conversations.find((x) => `c-${x.id}` === id);
      if (c) Object.assign(c, remote); else data.conversations.unshift(remote);
      return;
    }
    data.projects ||= [];
    const p = data.projects.find((x) => `p-${x.id}` === id);
    if (!p) { data.projects.push({ ...remote, history: [] }); return; }
    // Binary files stay in the browser that made them.
    const blobs = Object.fromEntries(Object.entries(p.files || {}).filter(([k, v]) => F.blobs?.isBlob(v) && !(k in (remote.files || {}))));
    Object.assign(p, remote, { files: { ...(remote.files || {}), ...blobs }, history: p.history || [] });
  }
  function drop(id) {
    if (id.startsWith("c-")) { const i = (data.conversations || []).findIndex((x) => `c-${x.id}` === id); if (i !== -1) data.conversations.splice(i, 1); }
    else if (id.startsWith("p-")) { const i = (data.projects || []).findIndex((x) => `p-${x.id}` === id); if (i !== -1 && data.projects.length > 1) data.projects.splice(i, 1); }
  }

  const tell = (key, text) => { if (warned[key]) return; warned[key] = true; F.toast(text); };

  async function pull(meta, local) {
    const r = await F.conn.data.changes(meta.cursor || 0);
    let changed = false;
    for (const it of r.items || []) {
      const m = meta.items[it.id];
      if (m && m.v >= it.v) continue;
      const mine = local[it.id];
      const editedHere = mine && (!m || mine.hash !== m.hash);
      if (it.deleted) {
        // Deleted on another device. If it changed here since, keep it (it's pushed again as new).
        if (!editedHere) { drop(it.id); changed = true; delete meta.items[it.id]; }
        else meta.items[it.id] = { v: 0, hash: "" };
        continue;
      }
      const got = await F.conn.data.get(it.id);
      if (editedHere) {
        // Changed in both places: merge now (the merged copy is pushed next).
        const { data: merged, conflicts } = S().mergeItem(it.kind, got.data, mine.data, m?.baseFiles || {});
        apply(it.id, merged);
        if (conflicts?.length) tell(`c${it.id}`, `“${it.name}” changed on another device too — both versions of ${conflicts.length === 1 ? "a file were" : `${conflicts.length} files were`} kept.`);
        meta.items[it.id] = { v: got.v, hash: "", baseFiles: it.kind === "project" ? S().fileHashes(got.data?.files) : undefined };
      } else {
        apply(it.id, got.data);
        const now = localItems()[it.id];
        meta.items[it.id] = { v: got.v, hash: now?.hash || "", baseFiles: it.kind === "project" ? S().fileHashes(got.data?.files) : undefined };
      }
      changed = true;
    }
    meta.cursor = Math.max(meta.cursor || 0, r.v || 0);
    return changed;
  }

  async function push(meta) {
    const local = localItems();
    let changed = false;
    for (const [id, it] of Object.entries(local)) {
      const m = meta.items[id];
      if (m && m.hash === it.hash) continue;
      if (id === "settings" && !m && Object.keys(it.data).length <= 2) continue; // nothing chosen yet
      try {
        const r = await F.conn.data.put({ id, name: it.name, base: m?.v || 0, data: it.data, baseFiles: m?.baseFiles });
        let hash = it.hash, files = it.data.files;
        if (r.merged && r.data) {
          apply(id, r.data);
          hash = localItems()[id]?.hash || "";
          files = r.data.files;
          changed = true;
          if (r.conflicts?.length) tell(`c${id}`, `“${it.name}” changed on another device too — both versions were kept.`);
        }
        meta.items[id] = { v: r.v, hash, baseFiles: it.kind === "project" ? S().fileHashes(files) : undefined };
        meta.cursor = Math.max(meta.cursor || 0, r.v);
      } catch (e) {
        if (e.status === 413 || e.status === 507) tell(`l${id}`, e.message);
        else throw e;
      }
    }
    // Deleted here (and synced before): delete it everywhere.
    for (const id of Object.keys(meta.items)) {
      if (local[id] || id === "settings") continue;
      const stillHere = id.startsWith("c-") ? (data.conversations || []).some((x) => `c-${x.id}` === id) : (data.projects || []).some((x) => `p-${x.id}` === id);
      if (stillHere) continue; // busy (a task running): not deleted
      try { const r = await F.conn.data.remove(id); meta.cursor = Math.max(meta.cursor, r.v || 0); } catch {}
      delete meta.items[id];
    }
    return changed;
  }

  async function run() {
    if (!user || disabled || data?.settings?.cloudSync === false || !F.syncCore) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const meta = loadMeta();
      const before = localItems();
      const pulled = await pull(meta, before);
      const merged = await push(meta);
      saveMeta(meta);
      if (pulled || merged) { F.saveData(user, data, { fromSync: true }); window.dispatchEvent(new CustomEvent("fizz:synced")); }
      F.sync.last = Date.now();
      F.sync.error = "";
    } catch (e) {
      if (e.status === 503 || e.status === 401) { disabled = true; F.sync.error = e.message; }
      else { F.sync.error = e.message; console.warn("[Fizz sync]", e); }
    } finally {
      busy = false;
      if (again) { again = false; schedule(1500); }
    }
  }
  const schedule = (ms = 3000) => { clearTimeout(timer); timer = setTimeout(run, ms); };

  // Every local save pushes a few seconds later.
  const save = F.saveData;
  F.saveData = (u, d, opts) => {
    if (!opts?.fromSync && user && u.id === user.id && d?.settings) {
      // Remember when each synced setting changed, so the newer choice wins between devices.
      const at = F.store.get(`fizz.sync2.settingsAt.${user.rid.id}`, {});
      const last = F.store.get(`fizz.sync2.settingsLast.${user.rid.id}`, {});
      let moved = false;
      for (const k of SETTINGS) if (JSON.stringify(d.settings[k]) !== JSON.stringify(last[k])) { at[k] = Date.now(); last[k] = d.settings[k]; moved = true; }
      if (moved) { F.store.set(`fizz.sync2.settingsAt.${user.rid.id}`, at); F.store.set(`fizz.sync2.settingsLast.${user.rid.id}`, last); }
    }
    const r = save(u, d, opts);
    if (!opts?.fromSync && user && u.id === user.id) schedule();
    return r;
  };

  async function startSync() {
    const st = await F.serverStatus().catch(() => null);
    if (!st?.tools?.sync) return;
    const u = F.auth.current();
    if (!u.rid || !(await F.rid?.token?.())) return;
    user = u;
    data = F.loadData(u);
    run();
    // Near real time: a cheap "anything new?" every 5 seconds while the page is visible.
    poller = setInterval(() => { if (!document.hidden) run(); }, 20000); // every 20 s while the tab is open (free Upstash: ~500K commands a month)
    document.addEventListener("visibilitychange", () => { if (!document.hidden) schedule(300); });
    addEventListener("online", () => schedule(300));
  }
  F.sync = { now: () => run(), start: startSync, last: 0, error: "" };
  if (document.documentElement.dataset.app) setTimeout(startSync, 2500);
})();
