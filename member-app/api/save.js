import { readJson, send, readTicket } from "../lib/http.js";
import { saveAppData } from "../lib/members.js";

// Saves what the member did in the app (steps, activities, challenges, check-ins) on her Zoho member record.
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  const id = readTicket(req);
  if (!id || id.startsWith("adm-")) return send(res, 401, { error: "signed-out" });
  try {
    const { data } = await readJson(req);
    if (!data || typeof data !== "object") return send(res, 400, { error: "no-data" });
    await saveAppData(id, { v: 1, savedAt: new Date().toISOString(), d: data.d || {}, pub: data.pub || {} });
    send(res, 200, { ok: true });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: "server" });
  }
}
