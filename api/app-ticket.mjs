import handler from "../netlify/functions/app-ticket.mjs";
import { route } from "../netlify/lib/vercel-adapter.mjs";
export const { GET } = route(handler, []);
