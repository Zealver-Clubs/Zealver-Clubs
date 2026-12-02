import crypto from "node:crypto";
import { readJson, send } from "../lib/http.js";
import { hasZoho, zpost, coql, trig } from "../lib/zoho.js";
import { activePlans, createPaymentRequest, multiEventDiscount, upiInfo } from "../lib/payments.js";

// Public sign-up form (replaces the ERP's membership registration page):
//   GET  → clubs and their plans with prices
//   POST → creates the member in Zoho with her own app link, plus her first payment request.
//          She lands in her app, pays by UPI and taps "I've paid"; the team checks it under Payments → To check.
const tries = globalThis.__zealverJoinTries || (globalThis.__zealverJoinTries = new Map());
const newCode = () => [...crypto.randomBytes(8)].map(b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
const SOURCES = ["Instagram", "Referral", "Classique Club", "Personal Network", "Zealver Network", "Demo"];

export default async function handler(req, res) {
  if (!hasZoho()) return send(res, 400, { error: "Sign-up isn't open yet." });
  try {
    if (req.method === "GET") {
      const plans = await activePlans(), clubs = {};
      for (const p of plans) (clubs[p.clubId] ||= { id: p.clubId, name: p.club, plans: [] }).plans.push({ id: p.id, name: p.name, cycle: p.cycle, sessions: p.sessions, price: p.price, fullAmount: p.fullAmount, eventDate: p.eventDate });
      return send(res, 200, { clubs: Object.values(clubs), tiers: [2, 3, 5, 7].map(n => ({ n, pct: multiEventDiscount(n) })), sources: SOURCES, upi: upiInfo() });
    }
    if (req.method !== "POST") return send(res, 405, { error: "POST only" });

    const ip = String(req.headers["x-forwarded-for"] || "local").split(",")[0];
    const t = tries.get(ip) || { n: 0, at: Date.now() };
    if (Date.now() - t.at > 60 * 60e3) { t.n = 0; t.at = Date.now(); }
    if (t.n >= 6) return send(res, 429, { error: "Too many sign-ups from here. Please call +91 91521 58933." });
    t.n++; tries.set(ip, t);

    const b = await readJson(req) || {};
    if (b.website) return send(res, 200, { ok: true }); // filled only by spam robots
    const first = String(b.first || "").trim().slice(0, 40), last = String(b.last || "").trim().slice(0, 40);
    const phone = String(b.phone || "").replace(/\D/g, "").slice(-10), emPhone = String(b.emPhone || "").replace(/\D/g, "").slice(-10);
    if (!first || phone.length !== 10) return send(res, 400, { error: "Please type your first name and 10-digit mobile number." });
    if (!b.emName || emPhone.length !== 10) return send(res, 400, { error: "Please give an emergency contact name and 10-digit number." });
    const plans = await activePlans(), chosen = [...new Set(b.planIds || [])].map(id => plans.find(p => p.id === id));
    if (!chosen.length || chosen.some(p => !p) || new Set(chosen.map(p => p.clubId)).size > 1) return send(res, 400, { error: "Please choose your plan." });

    const dup = await coql(`select Name from Members where Mobile_Number like '%${phone}' limit 1`);
    if (dup.length) return send(res, 409, { error: "This number is already with Zealver. Please ask the Zealver team on WhatsApp for your app link: +91 91521 58933." });

    const rec = { Name: [first, last].filter(Boolean).join(" "), First_Name: first, Last_Name: last || null, Mobile_Number: "+91" + phone,
      Email: b.email ? String(b.email).trim().slice(0, 100) : null, Date_of_Birth: /^\d{4}-\d\d-\d\d$/.test(b.dob || "") ? b.dob : null, Gender: "Female",
      Type_of_Membership: chosen[0].clubId, Is_Active: true, Emergency_Contact_Name: String(b.emName).slice(0, 80), Emergency_Contact_Phone: "+91" + emPhone,
      Emergency_Contact_Relationship: ["Family", "Friend", "Legal Guardian"].includes(b.emRel) ? b.emRel : null,
      Source: SOURCES.includes(b.source) ? b.source : null, Source_Details: "Signed up on the Zealver app", App_Code: newCode(),
      Media_Consent: b.mediaConsent === "Yes" ? "Yes" : b.mediaConsent === "No" ? "No" : null };
    const r = await zpost("/Members", { data: [rec], trigger: trig() });
    const id = r.data?.[0]?.details?.id;
    if (!id) return send(res, 400, { error: "Couldn't save. Please try again or call +91 91521 58933." });
    const start = chosen[0].cycle === "Once" ? undefined : (/^\d{4}-\d\d-\d\d$/.test(b.start || "") ? b.start : undefined);
    await createPaymentRequest({ memberId: id, planIds: chosen.map(p => p.id), start, kind: "New member", by: "Self sign-up" });
    send(res, 200, { ok: true, code: rec.App_Code });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: "Something went wrong. Please try again or call +91 91521 58933." });
  }
}
