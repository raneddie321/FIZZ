// Fizz sync v2 storage (docs/sync.md): a user's chats, projects and settings in Upstash Redis, with a version clock,
// tombstones, per-item locks and server-side merging when two devices changed the same item.
import { redis } from "./kv.mjs";
import { mergeItem, SYNC_LIMITS } from "./sync-core.mjs";

const K = (uid, ...parts) => ["fizz", "u", uid, ...parts].join(":");
export const validItemId = (id) => /^(?:[cp]-[\w-]{1,80}|settings)$/.test(String(id || ""));
const kindOf = (id) => (id === "settings" ? "settings" : id.startsWith("c-") ? "chat" : "project");
const fail = (status, message, code = "error") => Object.assign(new Error(message), { status, code });
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

function parseIndex(flat) {
  const out = {};
  for (let i = 0; i + 1 < (flat || []).length; i += 2) { try { out[flat[i]] = JSON.parse(flat[i + 1]); } catch {} }
  return out;
}
export async function index(uid) { return parseIndex((await redis([["HGETALL", K(uid, "idx")]]))[0]); }

/** Everything changed after version `since` → { v, items: [{ id, kind, name, v, updated, size, deleted }] }. */
export async function changes(uid, since = 0) {
  const [seq, flat] = await redis([["GET", K(uid, "seq")], ["HGETALL", K(uid, "idx")]]);
  const idx = parseIndex(flat);
  const items = Object.entries(idx).filter(([, m]) => m.v > since).map(([id, m]) => ({ id, kind: m.kind, name: m.name, v: m.v, updated: m.updated, size: m.size, ...(m.deleted ? { deleted: true } : {}) }));
  items.sort((a, b) => a.v - b.v);
  return { v: Number(seq) || 0, items };
}

async function readData(uid, id, meta) {
  if (!meta || meta.deleted) return null;
  const parts = await redis(Array.from({ length: meta.chunks }, (_, i) => ["GET", K(uid, "i", id, String(i))]));
  if (parts.some((p) => p == null)) throw fail(500, "This item is incomplete on the server. Save it again from a device that has it.", "incomplete");
  return JSON.parse(parts.join(""));
}

export async function get(uid, id) {
  if (!validItemId(id)) throw fail(400, "Bad id.");
  const meta = (await index(uid))[id];
  if (!meta) throw fail(404, "Not found.", "not_found");
  return { id, v: meta.v, kind: meta.kind, deleted: Boolean(meta.deleted), data: await readData(uid, id, meta) };
}

async function withLock(uid, id, fn) {
  const lock = K(uid, "lock", id);
  for (let i = 0; i < 25; i++) {
    const [ok] = await redis([["SET", lock, "1", "NX", "PX", "10000"]]);
    if (ok) { try { return await fn(); } finally { await redis([["DEL", lock]]).catch(() => {}); } }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw fail(503, "Another device is saving this right now. Try again in a moment.", "busy");
}

async function write(uid, id, kind, name, data, prev, idx) {
  const text = JSON.stringify(data ?? null);
  if (text.length > SYNC_LIMITS.item) throw fail(413, `This ${kind === "project" ? "project" : kind === "chat" ? "chat" : "item"} is too big to sync (${mb(text.length)} of ${mb(SYNC_LIMITS.item)}). It stays on this device.`, "too_large");
  const used = Object.entries(idx).reduce((n, [k, m]) => n + (k === id || m.deleted ? 0 : m.size || 0), 0);
  if (used + text.length > SYNC_LIMITS.user) throw fail(507, `Your Fizz cloud storage is full (${mb(used)} of ${mb(SYNC_LIMITS.user)}). Delete old projects or chats to sync more.`, "storage_full");
  const chunks = Math.max(1, Math.ceil(text.length / SYNC_LIMITS.chunk));
  const cmds = [];
  for (let i = 0; i < chunks; i++) cmds.push(["SET", K(uid, "i", id, String(i)), text.slice(i * SYNC_LIMITS.chunk, (i + 1) * SYNC_LIMITS.chunk)]);
  const stale = Array.from({ length: Math.max(0, (prev?.chunks || 0) - chunks) }, (_, i) => K(uid, "i", id, String(chunks + i)));
  if (stale.length) cmds.push(["DEL", ...stale]);
  await redis(cmds);
  const [v] = await redis([["INCR", K(uid, "seq")]]);
  const meta = { kind, name: String(name || "").slice(0, 120), v: Number(v), updated: Date.now(), size: text.length, chunks };
  await redis([["HSET", K(uid, "idx"), id, JSON.stringify(meta)]]);
  return meta;
}

/**
 * Saves an item. `base` is the version the device last had (0 for a new item). When the server moved on since then,
 * the two copies are merged (chats by message, projects per file with `baseFiles`, settings per field) and the merged
 * copy is saved and returned. → { ok, v, merged, data?, conflicts }
 */
export async function put(uid, { id, name, base = 0, data, baseFiles }) {
  if (!validItemId(id)) throw fail(400, "Bad id.");
  if (data == null || typeof data !== "object") throw fail(400, "Nothing to save.");
  const kind = kindOf(id);
  return withLock(uid, id, async () => {
    const idx = await index(uid);
    const prev = idx[id];
    const current = prev && !prev.deleted ? prev : null;
    if (!current || Number(base) === current.v) {
      const meta = await write(uid, id, kind, name, data, prev, idx);
      return { ok: true, v: meta.v, merged: false, conflicts: [] };
    }
    const server = await readData(uid, id, current);
    const { data: merged, conflicts } = mergeItem(kind, server, data, baseFiles);
    const meta = await write(uid, id, kind, name || current.name, merged, prev, idx);
    return { ok: true, v: meta.v, merged: true, data: merged, conflicts };
  });
}

/** Deletes an item, leaving a tombstone so other devices delete their copy too. */
export async function remove(uid, id) {
  if (!validItemId(id)) throw fail(400, "Bad id.");
  return withLock(uid, id, async () => {
    const idx = await index(uid);
    const prev = idx[id];
    if (!prev || prev.deleted) return { ok: true, v: prev?.v || 0 };
    await redis([["DEL", ...Array.from({ length: prev.chunks || 1 }, (_, i) => K(uid, "i", id, String(i)))]]);
    const [v] = await redis([["INCR", K(uid, "seq")]]);
    await redis([["HSET", K(uid, "idx"), id, JSON.stringify({ kind: prev.kind, name: prev.name, v: Number(v), updated: Date.now(), size: 0, chunks: 0, deleted: true })]]);
    return { ok: true, v: Number(v) };
  });
}
