import { zget, zpost, zput, coql, q, trig, runWorkflows } from "./zoho.js";
import { todayIST } from "./records.js";

// Payments and renewals, replacing the ERP's payment pages.
// A payment request lives in Zoho "App Payments". When it is paid (Razorpay confirms, or the team marks it paid),
// a Subscription is created in Zoho exactly once, and the member's app shows "Paid".

const DAY = 864e5;
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// ---------- plans and prices (same rule as the ERP: Zoho Amount minus the plan's Discount %) ----------
export async function activePlans() {
  const rows = await coql("select Name, Payment_Cycle, Amount, Discount, Total_session, Is_Active, Membership_type from Plans_Module where Is_Active = true limit 200");
  return rows.map(p => {
    const amount = Number(p.Amount) || 0, disc = Number(p.Discount) || 0;
    return { id: p.id, name: p.Name, cycle: p.Payment_Cycle, sessions: Number(p.Total_session) || 0, fullAmount: amount, discount: disc,
      price: Math.round(amount * (1 - disc / 100)), clubId: p.Membership_type?.id || null, club: p.Membership_type?.name || "" };
  });
}

// End date like the Zoho rule in the ERP notes: the Nth Tue/Thu class from the start (N = sessions),
// or the event date for a one-off ("Once") plan named like "9 December – 1980s Hits".
export function endDateFor(plan, start) {
  if (plan.cycle === "Once") {
    const m = String(plan.name).match(/^(\d{1,2})\s+([A-Za-z]+)/);
    if (m && MONTHS.includes(m[2].toLowerCase())) {
      let y = Number(start.slice(0, 4)); let d = `${y}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      if (d < start) d = `${y + 1}${d.slice(4)}`;
      return d;
    }
    return start;
  }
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
export async function createPaymentRequest({ memberId, planId, amount, start, link, kind, by, appUrl }) {
  const plans = await activePlans(), plan = plans.find(p => p.id === planId);
  if (!plan) throw new Error("Choose an active plan.");
  const m = (await zget(`/Members/${q(memberId)}?fields=Name,First_Name,Mobile_Number,Email`)).data?.[0];
  if (!m) throw new Error("Member not found.");
  const price = Number(amount) > 0 ? Math.round(Number(amount)) : plan.price;
  const rec = { Name: `${m.Name} · ${plan.name} (${plan.cycle})`.slice(0, 120), Member: memberId, Plan: planId, Payment_Kind: kind || "Renewal",
    Amount: price, Start_Date: start || todayIST(), Payment_Status: "Pending", Requested_By: by || "" };
  if (link) rec.Payment_Link = link;
  const created = await zpost("/App_Payments", { data: [rec] });
  const id = created.data?.[0]?.details?.id;
  if (!id) throw new Error(created.data?.[0]?.message || "Couldn't save the payment request.");
  if (!link && hasRazorpay()) {
    const pl = await rzp("POST", "/payment_links", { amount: price * 100, currency: "INR", accept_partial: false, reference_id: id,
      description: `Zealver Clubs · ${plan.name} (${plan.cycle})`.slice(0, 2048),
      customer: { name: m.Name, contact: String(m.Mobile_Number || "").replace(/\s/g, ""), ...(m.Email ? { email: m.Email } : {}) },
      notify: { sms: false, email: false }, reminder_enable: false, notes: { zoho_payment_id: id, member: memberId },
      ...(appUrl ? { callback_url: appUrl, callback_method: "get" } : {}) });
    await zput(`/App_Payments/${id}`, { data: [{ Payment_Link: pl.short_url, Razorpay_Link_ID: pl.id }] });
    return { id, link: pl.short_url };
  }
  return { id, link: link || "" };
}

// ---------- mark paid → create the Subscription once ----------
export async function markPaid(paymentId, { mode = "Other", reference = "", paidOn } = {}) {
  const p = (await zget(`/App_Payments/${q(paymentId)}`)).data?.[0];
  if (!p) throw new Error("Payment not found.");
  if (p.Payment_Status === "Paid" && p.Subscription_Created) return { already: true, subscriptionId: p.Subscription_Created.id };
  const plan = (await activePlans()).find(x => x.id === p.Plan?.id) || await planById(p.Plan?.id);
  const start = p.Start_Date || todayIST(), end = endDateFor(plan, start), day = paidOn || todayIST();
  // Mark paid first, so a second click can't create a second subscription.
  await zput(`/App_Payments/${q(paymentId)}`, { data: [{ Payment_Status: "Paid", Paid_On: day, Payment_Mode: mode, Payment_Reference: String(reference).slice(0, 120) }], trigger: [] });
  const sub = { Member_Name: p.Member.id, Plan: plan.id, Membership_Type: plan.clubId, Plan_Strat_Date: start, Payment_Cycle: plan.cycle,
    Allowed_Session_Count: String(plan.sessions), Pending_Session_Count: String(plan.sessions), Amount: String(p.Amount), Mode_of_Payment: mode,
    Payment_ID: String(reference || p.Razorpay_Link_ID || "").slice(0, 120), Payment_Status: "Paid", Date: day, Billing_Date: day,
    Description: `Created by the Zealver app from payment ${paymentId}` };
  if (!runWorkflows()) sub.Plan_End_Date = end; // live Zoho sets the end date with its own rule
  const r = await zpost("/Subscription", { data: [sub], trigger: trig() });
  const subId = r.data?.[0]?.details?.id;
  if (!subId) throw new Error("Paid, but the subscription wasn't created: " + (r.data?.[0]?.message || "unknown") + ". Try 'Mark as paid' again.");
  await zput(`/App_Payments/${q(paymentId)}`, { data: [{ Subscription_Created: subId }], trigger: [] });
  return { subscriptionId: subId, start, end };
}
async function planById(id) {
  const p = (await zget(`/Plans_Module/${q(id)}`)).data?.[0];
  return { id: p.id, name: p.Name, cycle: p.Payment_Cycle, sessions: Number(p.Total_session) || 0, clubId: p.Membership_type?.id };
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
export async function memberPayments(memberId) {
  let rows = await coql(`select Name, Plan, Amount, Start_Date, Payment_Link, Razorpay_Link_ID, Payment_Status, Paid_On, Payment_Kind from App_Payments where Member = '${q(memberId)}' and Payment_Status in ('Pending', 'Paid') order by Created_Time desc limit 5`).catch(() => []);
  let changed = false;
  for (const p of rows) if (await checkRazorpay(p).catch(() => false)) changed = true;
  if (changed) rows = await coql(`select Name, Plan, Amount, Start_Date, Payment_Link, Payment_Status, Paid_On, Payment_Kind from App_Payments where Member = '${q(memberId)}' and Payment_Status in ('Pending', 'Paid') order by Created_Time desc limit 5`).catch(() => []);
  const today = todayIST();
  return rows.filter(p => p.Payment_Status === "Pending" ? !!p.Payment_Link : p.Paid_On && p.Paid_On >= addDays(today, -7))
    .map(p => ({ id: p.id, plan: p.Plan?.name || p.Name, amount: Number(p.Amount) || 0, start: p.Start_Date, link: p.Payment_Link, status: p.Payment_Status, paidOn: p.Paid_On, kind: p.Payment_Kind }));
}
