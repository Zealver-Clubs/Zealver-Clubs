import { readJson, send, readTicket } from "../lib/http.js";
import { loadMember, sendToTeam } from "../lib/members.js";

// Class ratings, check-ins, suggestions, surveys and stories become App Feedback records in Zoho.
// Referrals become a new Lead for the team to call.
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  const id = readTicket(req);
  if (!id || id.startsWith("adm-")) return send(res, 401, { error: "signed-out" });
  try {
    const entry = await readJson(req);
    const member = await loadMember(id);
    if (!member) return send(res, 401, { error: "signed-out" });
    await sendToTeam(id, member, entry || {});
    send(res, 200, { ok: true });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: "server" });
  }
}
