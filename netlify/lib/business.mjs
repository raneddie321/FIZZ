// Fizz for Business: a business adds itself once (name, what it does, where, how to reach it); after Fizz approves
// it, Fizz suggests it under its answers when someone asks about something it does. A paid promotion puts it first,
// always marked "Sponsored", and only for Free accounts. Fizz's own answer is never for sale, and a business never
// sees what anyone wrote: only how many people saw its card and opened it.
// Storage (Upstash Redis): fizz:biz (hash id → business), fizz:biz:stats:<id> (hash views/clicks), fizz:u:<uid>:biz.
import { redis } from "./kv.mjs";

const fail = (status, message, code = "error") => Object.assign(new Error(message), { status, code });
const ALL = "fizz:biz";
const uid8 = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const CATEGORIES = ["Food & drink", "Shopping", "Beauty & health", "Home services", "Professional services", "Education", "Tech & software", "Travel & stay", "Events & entertainment", "Auto", "Sports & fitness", "Other"];

const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
function validate(d) {
  const b = {
    name: clean(d.name, 80), category: CATEGORIES.includes(d.category) ? d.category : "Other", description: clean(d.description, 500),
    city: clean(d.city, 60), address: clean(d.address, 120), phone: clean(d.phone, 30).replace(/[^\d+\-() ]/g, ""),
    website: clean(d.website, 200), hours: clean(d.hours, 120), logo: clean(d.logo, 300),
    keywords: (Array.isArray(d.keywords) ? d.keywords : String(d.keywords || "").split(",")).map((k) => clean(k, 30)).filter(Boolean).slice(0, 15),
  };
  if (b.name.length < 2) throw fail(400, "Add the business's name.");
  if (b.description.length < 20) throw fail(400, "Describe what the business does in a sentence or two (at least 20 characters).");
  for (const k of ["website", "logo"]) if (b[k] && !/^https:\/\/[^\s]+\.[^\s]+/.test(b[k])) throw fail(400, `The ${k === "logo" ? "logo address" : "website"} has to start with https://`);
  if (!b.website && !b.phone) throw fail(400, "Add a website or a phone number, so people can reach the business.");
  return b;
}

async function all() {
  const [flat] = await redis([["HGETALL", ALL]]);
  const out = {};
  for (let i = 0; i + 1 < (flat || []).length; i += 2) { try { out[flat[i]] = JSON.parse(flat[i + 1]); } catch {} }
  return out;
}
async function one(id) { const [raw] = await redis([["HGET", ALL, id]]); try { return raw ? JSON.parse(raw) : null; } catch { return null; } }
const put = (b) => redis([["HSET", ALL, b.id, JSON.stringify(b)]]);
const promoted = (b) => (b.promotedUntil || 0) > Date.now();
async function stats(id) {
  const [flat] = await redis([["HGETALL", `fizz:biz:stats:${id}`]]);
  const s = { views: 0, clicks: 0 };
  for (let i = 0; i + 1 < (flat || []).length; i += 2) s[flat[i]] = Number(flat[i + 1]) || 0;
  return s;
}

/** A business sent for review (new, or changed: changes are checked again before it shows). */
export async function save(uid, data) {
  const fields = validate(data || {});
  if (data?.id) {
    const b = await one(String(data.id));
    if (!b || b.owner !== uid) throw fail(404, "Not found.");
    const next = { ...b, ...fields, status: "pending", updated: Date.now() };
    await put(next);
    return next;
  }
  const mine = Object.values(await all()).filter((b) => b.owner === uid);
  if (mine.length >= 5) throw fail(400, "An account can list up to 5 businesses.");
  const b = { id: uid8(), owner: uid, ...fields, status: "pending", created: Date.now(), updated: Date.now(), promotedUntil: 0 };
  await put(b);
  return b;
}
export async function mine(uid) {
  const list = Object.values(await all()).filter((b) => b.owner === uid).sort((a, b) => b.created - a.created);
  return Promise.all(list.map(async (b) => ({ ...b, promoted: promoted(b), stats: await stats(b.id) })));
}
export async function remove(uid, id, { admin = false } = {}) {
  const b = await one(id);
  if (!b || (b.owner !== uid && !admin)) throw fail(404, "Not found.");
  await redis([["HDEL", ALL, id], ["DEL", `fizz:biz:stats:${id}`]]);
  return { ok: true };
}

// ---------- review (the site's admins: FIZZ_ADMINS) ----------
export async function pending() { return Object.values(await all()).filter((b) => b.status === "pending").sort((a, b) => a.updated - b.updated); }
export async function review(id, decision, note = "") {
  const b = await one(id);
  if (!b) throw fail(404, "Not found.");
  b.status = decision === "approve" ? "approved" : "rejected";
  b.note = clean(note, 200);
  b.reviewed = Date.now();
  await put(b);
  return b;
}

/** Stripe: a paid promotion started, renewed or ended (until = 0). Only for the business's own owner. */
export async function setPromotion(id, uid, until) {
  const b = await one(id);
  if (!b || b.owner !== uid) return;
  b.promotedUntil = until;
  await put(b);
}

// ---------- matching a question ----------
const STOP = new Set("a an the and or of for to in on at by with from near me my i you we can could would should what which who where how is are be best good great find recommend recommendation suggest some any please want need looking around open now today tomorrow אני את אתה של על עם או גם רוצה מחפש מחפשת צריך צריכה תמליץ תמליצי ממליץ המלצה הכי טוב טובה טובים איפה מה מי יש לי בבקשה קרוב ליד".split(" "));
const words = (s) => String(s || "").toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w));
// A word and its simple plural / Hebrew prefix forms count as the same ("bakeries" ~ "bakery", "במאפייה" ~ "מאפייה").
const stem = (w) => w.replace(/^(ה|ב|ל|מ|ו|ש|כ)(?=\p{L}{3,})/u, "").replace(/(ies)$/, "y").replace(/(es|s)$/, "").replace(/(ים|ות)$/, "");

/**
 * Up to 3 approved businesses for a question → [{ id, name, category, description, city, website, phone, logo, sponsored }].
 * Strong words (name, category, keywords) must match; a promoted business comes first, marked sponsored, only when
 * `ads` (Free accounts). Each card shown counts as a view.
 */
export async function match(question, { city = "", ads = true, limit = 3 } = {}) {
  const q = new Set(words(question).map(stem));
  if (!q.size) return [];
  const qCity = new Set(words(city).map(stem));
  const scored = [];
  for (const b of Object.values(await all())) {
    if (b.status !== "approved") continue;
    const strong = new Set([...words(b.name), ...words(b.category), ...b.keywords.flatMap(words)].map(stem));
    const weak = new Set(words(b.description).map(stem));
    const place = new Set([...words(b.city), ...words(b.address)].map(stem));
    let s = 0, hits = 0;
    for (const w of q) { if (strong.has(w)) { s += 3; hits++; } else if (weak.has(w)) s += 1; if (place.has(w) || qCity.has(w) && place.has(w)) s += 2; }
    if (!hits || s < 3) continue;
    const sponsored = ads && promoted(b);
    scored.push({ b, s: s + (sponsored ? 100 : 0), sponsored });
  }
  scored.sort((x, y) => y.s - x.s);
  const top = scored.slice(0, limit);
  if (top.length) await redis(top.map(({ b }) => ["HINCRBY", `fizz:biz:stats:${b.id}`, "views", "1"])).catch(() => {});
  return top.map(({ b, sponsored }) => ({ id: b.id, name: b.name, category: b.category, description: b.description, city: b.city, address: b.address, website: b.website, phone: b.phone, hours: b.hours, logo: b.logo, sponsored }));
}

/** Someone opened a business's card → where to send them. */
export async function click(id) {
  const b = await one(id);
  if (!b || b.status !== "approved") throw fail(404, "Not found.");
  await redis([["HINCRBY", `fizz:biz:stats:${id}`, "clicks", "1"]]).catch(() => {});
  return { website: b.website, phone: b.phone };
}
