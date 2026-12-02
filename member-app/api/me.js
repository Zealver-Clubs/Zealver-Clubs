import { send, readTicket } from "../lib/http.js";
import { loadMember, challengeCrews } from "../lib/members.js";
import { upiInfo } from "../lib/payments.js";

// The signed-in member: profile, membership status, attendance, saved app data, and who else is in each challenge.
export default async function handler(req, res) {
  const id = readTicket(req);
  if (!id || id.startsWith("adm-")) return send(res, 401, { error: "signed-out" });
  try {
    const member = await loadMember(id);
    if (!member) return send(res, 401, { error: "signed-out" });
    let crews = {};
    try { crews = await challengeCrews(id); } catch (e) { console.error(e); }
    send(res, 200, { member, crews, upi: upiInfo() });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: "server" });
  }
}
