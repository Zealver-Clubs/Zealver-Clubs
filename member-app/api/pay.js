import { readJson, send, readTicket } from "../lib/http.js";
import { loadMember } from "../lib/members.js";
import { hasZoho } from "../lib/zoho.js";
import { plansForMember, memberRequest, memberSaysPaid, multiEventDiscount, upiInfo } from "../lib/payments.js";

// A member's own payments from her app:
//   GET                                   → the plans she can pay for (her club), with prices
//   POST { action: "request", planIds }   → "Renew" / pick events: makes a payment request she can pay now
//   POST { action: "paid", id, note }     → "I've paid": her membership starts now; the team checks the money arrived
export default async function handler(req, res) {
  const id = readTicket(req);
  if (!id || id.startsWith("adm-")) return send(res, 401, { error: "signed-out" });
  if (!hasZoho()) return send(res, 400, { error: "Payments need Zoho to be connected." });
  try {
    const member = await loadMember(id);
    if (!member) return send(res, 401, { error: "signed-out" });
    if (req.method === "GET") {
      const plans = (await plansForMember(member.clubTypeId)).map(p => ({ id: p.id, name: p.name, cycle: p.cycle, sessions: p.sessions, price: p.price, fullAmount: p.fullAmount, eventDate: p.eventDate }));
      return send(res, 200, { plans, tiers: [2, 3, 5, 7].map(n => ({ n, pct: multiEventDiscount(n) })), upi: upiInfo() });
    }
    const body = await readJson(req);
    if (body.action === "request") return send(res, 200, { ok: true, ...(await memberRequest(member, body.planIds)) });
    if (body.action === "paid") return send(res, 200, { ok: true, ...(await memberSaysPaid(id, String(body.id || ""), String(body.note || "").trim())) });
    send(res, 400, { error: "Unknown action" });
  } catch (e) {
    console.error(e);
    send(res, 400, { error: e.message || "server" });
  }
}
