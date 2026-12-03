import { error, json, readJson, sameOrigin } from "../lib/util.mjs";
import { requireUser } from "../lib/auth.mjs";
import { clerkConfigured } from "../lib/clerk.mjs";
import { kvConfigured } from "../lib/kv.mjs";
import { changes, get, put, remove } from "../lib/data-store.mjs";

// Fizz sync v2 (docs/sync.md): a RanEddie ID user's chats, projects and settings, for the website and the app.
// The app isn't a browser: it proves who it is with the RanEddie ID token (Authorization: Bearer), not cookies.
export default async (req) => {
  if (!kvConfigured() || !clerkConfigured()) return error(503, "Cloud sync isn't turned on for Fizz yet (the server needs Upstash Redis).", "not_configured");
  // A bearer token can't be sent by another site's page, so only cookie-less calls skip the Origin check.
  if (!req.headers.get("authorization") && !sameOrigin(req)) return error(403, "Not allowed.");
  const who = await requireUser(req);
  if (who.response) return who.response;
  const uid = who.userId;
  const url = new URL(req.url);
  try {
    if (req.method === "GET" && url.searchParams.has("id")) return json(await get(uid, url.searchParams.get("id")));
    if (req.method === "GET") return json(await changes(uid, Number(url.searchParams.get("since")) || 0));
    if (req.method === "PUT") return json(await put(uid, await readJson(req, 6_000_000)));
    if (req.method === "DELETE") return json(await remove(uid, url.searchParams.get("id")));
    return error(405, "Use GET, PUT or DELETE.");
  } catch (e) {
    if (e.status && e.status < 500 || e.code) return error(e.status || 500, e.message, e.code || "error");
    console.error("[data]", e);
    return error(502, "Fizz couldn't reach its storage. Please try again.");
  }
};
