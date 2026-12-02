import { zget, zpost, zput, zdel, coql, q, trig, runWorkflows } from "./zoho.js";
import { todayIST } from "./records.js";

// Payments and renewals, replacing the ERP's payment pages.
// A payment request lives in Zoho "App Payments". When it is paid, a Subscription is created in Zoho exactly once
// and the member's app shows "Paid". It is paid when:
//  - the member taps "I've paid" in her app (UPI or cash). Her membership starts straight away and the payment is
//    marked "To check" so the team confirms the money arrived (or taps "Not received", which undoes it), or
//  - the team taps "Mark as paid" in the admin view, or
//  - Razorpay confirms the link (only when RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are set; off for now).

const DAY = 864e5;
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// Where members pay by UPI. Not secret: it is printed on the Zealver QR code. Set ZEALVER_UPI_ID in Vercel.
export const upiInfo = () => process.env.ZEALVER_UPI_ID ? { id: process.env.ZEALVER_UPI_ID.trim(), name: (process.env.ZEALVER_UPI_NAME || "Zealver Clubs").trim() } : null;

// ---------- plans and prices (same rule as the ERP: Zoho Amount minus the plan's Discount %) ----------
const shape = p => {
  const amount = Number(p.Amount) || 0, disc = Math.abs(Number(p.Discount) || 0);
  return { id: p.id, name: p.Name, cycle: p.Payment_Cycle, sessions: Number(p.Total_session) || 0, fullAmount: amount, discount: disc,
    price: Math.round(amount * (1 - disc / 100)), clubId: p.Membership_type?.id || null, club: p.Membership_type?.name || "" };
};
export async function activePlans() {
  const rows = await coql("select Name, Payment_Cycle, Amount, Discount, Total_session, Is_Active, Membership_type from Plans_Module where Is_Active = true limit 200");
  const today = todayIST();
  // One-off events (South Mumbai) disappear once their date has passed.
  return rows.map(shape).map(p => ({ ...p, eventDate: p.cycle === "Once" ? eventDate(p.name, today) : null }))
    .filter(p => !p.eventDate || p.eventDate >= today);
}
const isSobo = p => /sobo/i.test(p.club || "");
// South Mumbai: booking several events together gets a discount on the combined price (same tiers as the ERP).
export const multiEventDiscount = n => (n >= 7 ? 20 : n >= 5 ? 15 : n >= 3 ? 10 : n === 2 ? 5 : 0);
export function quote(plans) {
  if (!plans.length) throw new Error("Choose a plan.");
  if (plans.length > 1) {
    if (!plans.every(isSobo) || new Set(plans.map(p => p.clubId)).size > 1) throw new Error("Only South Mumbai events can be paid for together.");
    const base = plans.reduce((s, p) => s + p.fullAmount, 0), pct = multiEventDiscount(plans.length);
    return { amount: Math.round(base * (1 - pct / 100)), discountPct: pct };
  }
  return { amount: plans[0].price, discountPct: plans[0].discount };
}

function eventDate(name, from) {
  const m = String(name).match(/^(\d{1,2})\s+([A-Za-z]+)/);
  if (!m || !MONTHS.includes(m[2].toLowerCase())) return null;
  const y = Number(from.slice(0, 4)), d = `${y}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return d < addDays(from, -180) ? `${y + 1}${d.slice(4)}` : d;
}

// End date:
//  - Class Pass: 12 sessions, valid for 3 months from the start date.
//  - One-off event ("Once", named like "9 December – 1980s Hits"): the event date.
//  - Monthly / Quarterly: the Nth Tue/Thu class from the start (N = sessions), like the Zoho rule in the ERP notes.
export function endDateFor(plan, start) {
  if (/class\s*pass/i.test(plan.cycle || "")) {
    const d = new Date(start + "T12:00:00Z"), day = d.getUTCDate();
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 3);
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
    return addDays(d.toISOString().slice(0, 10), -1);
  }
  if (plan.cycle === "Once") return eventDate(plan.name, addDays(start, -1)) || start;
  const n = plan.sessions || 8; let d = start, count = 0;
  for (let i = 0; i < 800; i++) { const w = new Date(d + "T12:00:00Z").getUTCDay(); if (w === 2 || w === 4) { count++; if (count >= n) return d; } d = addDays(d, 1); }
  return addDays(start, 30);
}

// ---------- Razorpay payment links (only when RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are set) ----------
export const hasRazorpay = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
async function rzp(method, path, body) {
  const r = await fetch("https://api.razorpay.com/v1" + path, { method, headers: { "Content-Type": "application/json",
    Authorization: "Basic " + Buffer.from(process.env.RAZORPAY_KEY_ID + ":" + process.env.RAZORPAY_KEY_SECRET).toString("base64") },
    body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Razorpay: " + (d.error?.description || r.status));
  return d;
}

// ---------- create a payment request ----------
export async function createPaymentRequest({ memberId, planId, planIds, amount, start, link, kind, by, appUrl }) {
  const all = await activePlans(), ids = [...new Set((planIds && planIds.length ? planIds : [planId]).filter(Boolean))];
  const plans = ids.map(id => all.find(p => p.id === id));
  if (!plans.length || plans.some(p => !p)) throw new Error("Choose an active plan.");
  const m = (await zget(`/Members/${q(memberId)}?fields=Name,First_Name,Mobile_Number,Email`)).data?.[0];
  if (!m) throw new Error("Member not found.");
  const price = Number(amount) > 0 ? Math.round(Number(amount)) : quote(plans).amount;
  const title = plans.length > 1 ? `${plans.length} events` : `${plans[0].name} (${plans[0].cycle})`;
  const rec = { Name: `${m.Name} · ${title}`.slice(0, 120), Member: memberId, Plan: plans[0].id, Plan_IDs: plans.length > 1 ? ids.join(",") : null,
    Payment_Kind: kind || "Renewal", Amount: price, Start_Date: start || todayIST(), Payment_Status: "Pending", Requested_By: by || "" };
  if (link) rec.Payment_Link = link;
  const created = await zpost("/App_Payments", { data: [rec] });
  const id = created.data?.[0]?.details?.id;
  if (!id) throw new Error(created.data?.[0]?.message || "Couldn't save the payment request.");
  if (!link && hasRazorpay()) {
    const pl = await rzp("POST", "/payment_links", { amount: price * 100, currency: "INR", accept_partial: false, reference_id: id,
      description: `Zealver Clubs · ${title}`.slice(0, 2048),
      customer: { name: m.Name, contact: String(m.Mobile_Number || "").replace(/\s/g, ""), ...(m.Email ? { email: m.Email } : {}) },
      notify: { sms: false, email: false }, reminder_enable: false, notes: { zoho_payment_id: id, member: memberId },
      ...(appUrl ? { callback_url: appUrl, callback_method: "get" } : {}) });
    await zput(`/App_Payments/${id}`, { data: [{ Payment_Link: pl.short_url, Razorpay_Link_ID: pl.id }] });
    return { id, link: pl.short_url, amount: price };
  }
  return { id, link: link || "", amount: price };
}

// ---------- mark paid → create the Subscription(s) once ----------
export async function markPaid(paymentId, { mode = "Other", reference = "", paidOn, byMember = false, note = "" } = {}) {
  const p = (await zget(`/App_Payments/${q(paymentId)}`)).data?.[0];
  if (!p) throw new Error("Payment not found.");
  if (p.Payment_Status === "Paid" && p.Subscription_Created) return { already: true, subscriptionId: p.Subscription_Created.id };
  if (p.Payment_Status === "Cancelled") throw new Error("This payment request was cancelled.");
  const ids = p.Plan_IDs ? String(p.Plan_IDs).split(",").filter(Boolean) : [p.Plan?.id];
  const all = await activePlans();
  const plans = await Promise.all(ids.map(async id => all.find(x => x.id === id) || await planById(id)));
  const start = p.Start_Date || todayIST(), day = paidOn || todayIST(), total = Number(p.Amount) || 0;
  // Mark paid first, so a second tap can't create a second subscription.
  await zput(`/App_Payments/${q(paymentId)}`, { data: [{ Payment_Status: "Paid", Paid_On: day, Payment_Mode: mode, Payment_Reference: String(reference).slice(0, 120),
    ...(byMember ? { Team_Check: "To check", Member_Says_Paid: new Date().toISOString().replace(/\.\d+Z$/, "+00:00"), Member_Payment_Note: String(note).slice(0, 120) } : { Team_Check: "Received" }) }], trigger: [] });
  // Several South Mumbai events paid together: one subscription per event, the amount shared in proportion.
  const base = plans.reduce((s, x) => s + (x.fullAmount || 0), 0) || plans.length;
  let left = total; const subIds = []; let firstEnd = null, lastEnd = null, firstStart = null;
  try {
    for (const [i, plan] of plans.entries()) {
      const share = i === plans.length - 1 ? left : Math.round(total * ((plan.fullAmount || 1) / base)); left -= share;
      const s = plan.cycle === "Once" ? (endDateFor(plan, start) || start) : start, end = endDateFor(plan, s);
      const sub = { Member_Name: p.Member.id, Plan: plan.id, Membership_Type: plan.clubId, Plan_Strat_Date: s, Payment_Cycle: plan.cycle,
        Allowed_Session_Count: String(plan.sessions), Pending_Session_Count: String(plan.sessions), Amount: String(share), Mode_of_Payment: mode,
        Payment_ID: String(reference || p.Razorpay_Link_ID || "").slice(0, 120), Payment_Status: "Paid", Date: day, Billing_Date: day,
        Description: `Created by the Zealver app from payment ${paymentId}${byMember ? " (member said she paid; team to check)" : ""}` };
      if (!runWorkflows()) sub.Plan_End_Date = end; // live Zoho sets the end date with its own rule
      const r = await zpost("/Subscription", { data: [sub], trigger: trig() });
      const subId = r.data?.[0]?.details?.id;
      if (!subId) throw new Error("the subscription wasn't created: " + (r.data?.[0]?.message || "unknown"));
      subIds.push(subId); firstStart = firstStart && firstStart < s ? firstStart : s; firstEnd ??= end; lastEnd = !lastEnd || end > lastEnd ? end : lastEnd;
    }
  } catch (e) {
    // Put it back to Pending so the next tap tries again cleanly.
    for (const id of subIds) await zdel(`/Subscription/${q(id)}`).catch(() => {});
    await zput(`/App_Payments/${q(paymentId)}`, { data: [{ Payment_Status: "Pending", Paid_On: null, Team_Check: null }], trigger: [] }).catch(() => {});
    throw new Error("Paid, but " + e.message + ". Try again.");
  }
  await zput(`/App_Payments/${q(paymentId)}`, { data: [{ Subscription_Created: subIds[0], Subscription_IDs: subIds.join(",") }], trigger: [] });
  return { subscriptionId: subIds[0], subscriptionIds: subIds, start: firstStart, end: lastEnd };
}
async function planById(id) {
  const p = (await zget(`/Plans_Module/${q(id)}`)).data?.[0];
  if (!p) throw new Error("The plan on this payment no longer exists.");
  return shape(p);
}

// The team checked the bank and the money did not arrive: remove the membership it started and put the request back.
export async function notReceived(paymentId) {
  const p = (await zget(`/App_Payments/${q(paymentId)}`)).data?.[0];
  if (!p) throw new Error("Payment not found.");
  const ids = p.Subscription_IDs ? String(p.Subscription_IDs).split(",").filter(Boolean) : p.Subscription_Created ? [p.Subscription_Created.id] : [];
  for (const id of ids) await zdel(`/Subscription/${q(id)}`).catch(() => {});
  await zput(`/App_Payments/${q(paymentId)}`, { data: [{ Payment_Status: "Pending", Paid_On: null, Subscription_Created: null, Subscription_IDs: null, Team_Check: "Not received" }], trigger: [] });
  return { removed: ids.length };
}

// If Razorpay says a link is paid, finish it. Safe to call often.
export async function checkRazorpay(p) {
  if (!hasRazorpay() || !p.Razorpay_Link_ID || p.Payment_Status !== "Pending") return false;
  const pl = await rzp("GET", `/payment_links/${encodeURIComponent(p.Razorpay_Link_ID)}`);
  if (pl.status !== "paid") return false;
  await markPaid(p.id, { mode: "Razorpay", reference: pl.payments?.[0]?.payment_id || pl.id });
  return true;
}

// ---------- the member's own payments, for her app ----------
const MINE = "select Name, Plan, Plan_IDs, Amount, Start_Date, Payment_Link, Razorpay_Link_ID, Payment_Status, Paid_On, Payment_Kind, Team_Check from App_Payments";
export async function memberPayments(memberId) {
  const read = () => coql(`${MINE} where Member = '${q(memberId)}' and Payment_Status in ('Pending', 'Paid') order by Created_Time desc limit 5`).catch(() => []);
  let rows = await read(), changed = false;
  for (const p of rows) if (await checkRazorpay(p).catch(() => false)) changed = true;
  if (changed) rows = await read();
  const today = todayIST();
  return rows.filter(p => p.Payment_Status === "Pending" || (p.Paid_On && p.Paid_On >= addDays(today, -7)))
    .map(p => ({ id: p.id, plan: p.Plan_IDs ? `${String(p.Plan_IDs).split(",").length} South Mumbai events` : p.Plan?.name || p.Name, amount: Number(p.Amount) || 0,
      start: p.Start_Date, link: p.Payment_Link || "", status: p.Payment_Status, paidOn: p.Paid_On, kind: p.Payment_Kind, toCheck: p.Team_Check === "To check" }));
}

// She taps "I've paid" in her app: the membership starts now, and the team checks the money arrived.
export async function memberSaysPaid(memberId, paymentId, note) {
  const p = (await zget(`/App_Payments/${q(paymentId)}`)).data?.[0];
  if (!p || p.Member?.id !== memberId) throw new Error("Payment not found.");
  if (p.Payment_Status === "Paid") return { already: true };
  return markPaid(paymentId, { mode: "UPI", reference: note, byMember: true, note });
}

// Plans she can choose from in her app (her own club), with today's prices.
export async function plansForMember(clubTypeId) {
  return (await activePlans()).filter(p => !clubTypeId || p.clubId === clubTypeId);
}

// She taps "Renew" (or picks events) in her app: a payment request she can pay straight away.
export async function memberRequest(member, planIds) {
  const mine = await plansForMember(member.clubTypeId), chosen = [...new Set(planIds || [])].map(id => mine.find(p => p.id === id));
  if (!chosen.length || chosen.some(p => !p)) throw new Error("Choose a plan.");
  // One open request at a time: replace any older one she made herself.
  const open = await coql(`select Requested_By from App_Payments where Member = '${q(member.id)}' and Payment_Status = 'Pending' limit 10`).catch(() => []);
  for (const o of open) if (o.Requested_By === "Member (app)") await zput(`/App_Payments/${q(o.id)}`, { data: [{ Payment_Status: "Cancelled" }], trigger: [] }).catch(() => {});
  const today = todayIST(), start = member.status === "active" && member.end >= today ? addDays(member.end, 1) : today;
  return createPaymentRequest({ memberId: member.id, planIds: chosen.map(p => p.id), start, kind: ["new", "trial"].includes(member.status) ? "New member" : "Renewal", by: "Member (app)" });
}
