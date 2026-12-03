// Fizz sync v2: how two copies of a chat, a project or the settings become one (docs/sync.md).
// Pure functions, no imports: the server, the website (static-site/assets/sync-core.js, generated) and tests share them.

/** A short, stable hash of a text (FNV-1a), used to tell whether a file changed since a device last synced it. */
export function textHash(s) {
  const t = String(s ?? "");
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + t.length.toString(36);
}

/** path → hash for a project's files (what a device sends as `baseFiles`). */
export const fileHashes = (files) => Object.fromEntries(Object.entries(files || {}).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, textHash(v)]));

const better = (a, b) => {
  // The same message on two devices: the finished one, then the longer one, then the later one.
  if (Boolean(a.pending) !== Boolean(b.pending)) return a.pending ? b : a;
  const la = String(a.content || "").length, lb = String(b.content || "").length;
  if (la !== lb) return la > lb ? a : b;
  return (b.at || 0) > (a.at || 0) ? b : a;
};

/** Messages of two copies of a conversation: the union by id, in time order. */
export function mergeMessages(a = [], b = []) {
  const byId = new Map();
  const order = [];
  for (const m of [...a, ...b]) {
    if (!m || !m.id) continue;
    if (!byId.has(m.id)) { byId.set(m.id, m); order.push(m.id); }
    else byId.set(m.id, better(byId.get(m.id), m));
  }
  // Stable: messages without a time keep their place after the one before them.
  let last = 0;
  const timed = order.map((id, i) => { const m = byId.get(id); last = Number(m.at) || last; return { m, t: last, i }; });
  timed.sort((x, y) => x.t - y.t || x.i - y.i);
  return timed.map((x) => x.m);
}

/** Two copies of a chat (a Fizz conversation, or a chat inside a project). */
export function mergeChat(server, mine) {
  if (!server) return mine;
  if (!mine) return server;
  const newer = (Number(mine.updated) || 0) >= (Number(server.updated) || 0) ? mine : server;
  return { ...server, ...mine, title: newer.title ?? mine.title ?? server.title, messages: mergeMessages(server.messages, mine.messages), updated: Math.max(Number(server.updated) || 0, Number(mine.updated) || 0) || undefined };
}

/** "src/app.js" → "src/app (other device).js" */
export function conflictPath(path, files) {
  const dot = path.lastIndexOf(".");
  const slash = path.lastIndexOf("/");
  const [stem, ext] = dot > slash + 1 ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
  let p = `${stem} (other device)${ext}`;
  for (let n = 2; files && p in files; n++) p = `${stem} (other device ${n})${ext}`;
  return p;
}

/**
 * Two copies of a project. `base` is path → hash of the files as the device last synced them (its common ancestor with
 * the server). → { data, conflicts: [paths kept as copies] }
 */
export function mergeProject(server, mine, base = {}) {
  if (!server) return { data: mine, conflicts: [] };
  if (!mine) return { data: server, conflicts: [] };
  const sf = server.files || {}, mf = mine.files || {};
  const files = {};
  const conflicts = [];
  for (const path of new Set([...Object.keys(sf), ...Object.keys(mf)])) {
    const s = sf[path], m = mf[path], b = base[path];
    const hs = s === undefined ? undefined : textHash(s), hm = m === undefined ? undefined : textHash(m);
    if (hs === hm) { if (s !== undefined) files[path] = s; continue; }
    if (b !== undefined) {
      if (hs === b) { if (m !== undefined) files[path] = m; continue; } // only this device changed it (or deleted it)
      if (hm === b) { if (s !== undefined) files[path] = s; continue; } // only the other side changed it
    } else if (s === undefined || m === undefined) { files[path] = s ?? m; continue; } // new on one side
    // Deleted on one side, changed on the other: the change wins.
    if (m === undefined) { files[path] = s; continue; }
    if (s === undefined) { files[path] = m; continue; }
    // Changed on both sides: this device's version, and the other one as a copy.
    files[path] = m;
    const copy = conflictPath(path, { ...sf, ...mf, ...files });
    files[copy] = s;
    conflicts.push(copy);
  }
  const sc = new Map((server.chats || []).map((c) => [c.id, c]));
  const chats = [];
  for (const c of mine.chats || []) { chats.push(mergeChat(sc.get(c.id), c)); sc.delete(c.id); }
  for (const c of sc.values()) chats.push(c);
  return { data: { ...server, ...mine, files, chats, remote: mine.remote ?? server.remote ?? null }, conflicts };
}

/** Two copies of the settings: per field, the newer write (each field carries its time in `_at`). */
export function mergeSettings(server = {}, mine = {}) {
  const sa = server._at || {}, ma = mine._at || {};
  const out = { ...server, _at: { ...sa } };
  for (const [k, v] of Object.entries(mine)) {
    if (k === "_at") continue;
    if (!(k in server) || (ma[k] || 0) >= (sa[k] || 0)) { out[k] = v; out._at[k] = ma[k] || Date.now(); }
  }
  return out;
}

/** Merges an item by kind ("chat" | "project" | "settings"). → { data, conflicts } */
export function mergeItem(kind, server, mine, baseFiles) {
  if (kind === "project") return mergeProject(server, mine, baseFiles || {});
  if (kind === "chat") return { data: mergeChat(server, mine), conflicts: [] };
  if (kind === "settings") return { data: mergeSettings(server, mine), conflicts: [] };
  return { data: mine, conflicts: [] };
}

export const SYNC_LIMITS = { item: 5 * 1048576, user: 40 * 1048576, chunk: 700_000 };
