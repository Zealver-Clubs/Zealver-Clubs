import { readJson, send, makeTicket } from "../lib/http.js";
import { findMemberId, loadMember } from "../lib/members.js";
import { upiInfo } from "../lib/payments.js";

// Sign in with a personal link code (…#m=CODE) or, when the Zealver team sets up a phone in class, a mobile number.
export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  try {
    const { code, phone } = await readJson(req);
    if (phone && process.env.ALLOW_PHONE_LOGIN === "false") return send(res, 403, { error: "phone-off" });
    const id = await findMemberId({ code: code && String(code).slice(0, 20), phone: phone && String(phone).slice(0, 20) });
    if (!id) return send(res, 404, { error: "not-found" });
    const member = await loadMember(id);
    if (!member) return send(res, 404, { error: "not-found" });
    send(res, 200, { ticket: makeTicket(id), member, upi: upiInfo() });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: "server" });
  }
}
