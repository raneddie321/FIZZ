// Small key-value store for Fizz's server features (daily limits, cloud sync).
// Upstash Redis when connected (Vercel → Storage → Upstash sets KV_REST_API_URL/TOKEN), otherwise an
// in-memory map that only lives as long as one server instance.
import { env } from "./util.mjs";

const memory = new Map();
export const kvConfigured = () => Boolean((env("KV_REST_API_URL") || env("UPSTASH_REDIS_REST_URL")) && (env("KV_REST_API_TOKEN") || env("UPSTASH_REDIS_REST_TOKEN")));

/** Runs Redis commands in one round trip: [["GET","k"],["SET","k","v"]] → results. */
export async function redis(commands) {
  const url = env("KV_REST_API_URL") || env("UPSTASH_REDIS_REST_URL");
  const token = env("KV_REST_API_TOKEN") || env("UPSTASH_REDIS_REST_TOKEN");
  if (!url || !token) return commands.map((c) => memoryCommand(c));
  const res = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw Object.assign(new Error(`Storage error ${res.status}`), { status: 502 });
  const out = await res.json();
  return out.map((r) => {
    if (r.error) throw Object.assign(new Error(r.error), { status: 502 });
    return r.result;
  });
}
const hash = (key) => { let h = memory.get(key); if (!(h instanceof Map)) { h = new Map(); memory.set(key, h); } return h; };
/** For tests: forget everything kept in memory. */
export const resetMemoryStore = () => memory.clear();
function memoryCommand([cmd, key, ...args]) {
  if (memory.size > 50_000) memory.clear();
  switch (cmd) {
    case "GET": return memory.get(key) ?? null;
    case "SET": {
      // SET key value [NX] [PX ms] — NX: only when the key doesn't exist (a lock). Expiry isn't kept in memory.
      if (args.map((a) => String(a).toUpperCase()).includes("NX") && memory.has(key)) return null;
      memory.set(key, String(args[0])); return "OK";
    }
    case "HSET": { const h = hash(key); for (let i = 0; i < args.length; i += 2) h.set(String(args[i]), String(args[i + 1])); return args.length / 2; }
    case "HGET": return hash(key).get(String(args[0])) ?? null;
    case "HGETALL": return [...hash(key)].flat();
    case "HDEL": { let n = 0; for (const f of args) n += hash(key).delete(String(f)) ? 1 : 0; return n; }
    case "DEL": { let n = 0; for (const k of [key, ...args]) n += memory.delete(k) ? 1 : 0; return n; }
    case "INCR": { const n = Number(memory.get(key) || 0) + 1; memory.set(key, String(n)); return n; }
    case "INCRBY": { const n = Number(memory.get(key) || 0) + Number(args[0]); memory.set(key, String(n)); return n; }
    case "HINCRBY": { const h = hash(key); const n = Number(h.get(String(args[0])) || 0) + Number(args[1]); h.set(String(args[0]), String(n)); return n; }
    case "EXPIRE": return 1;
    default: throw new Error(`Unsupported command ${cmd}`);
  }
}

/** A daily counter: returns false once `limit` is reached for this key today (UTC). */
export function quotaCounter() {
  return async (key, limit) => {
    const k = `fizz-quota:${key}`;
    const [n] = await redis([["INCR", k], ["EXPIRE", k, "172800"]]);
    return Number(n) <= limit;
  };
}
export const today = () => new Date().toISOString().slice(0, 10);
