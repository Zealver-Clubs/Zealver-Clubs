import { coql, q, zpost } from "./zoho.js";
import { todayIST } from "./records.js";
import { addDays } from "./payments.js";

// The ERP's reports, read straight from Zoho:
//  - payments report (the weekly payment report; the same table downloads as the GST CSV)
//  - renewals due (Monthly 21 days after start, Quarterly 2 months + 21 days after start — the ERP rule;
//    Class Pass when it ends within 14 days or has 2 or fewer sessions left)
//  - attendance not marked for a class today
// A daily job (api/cron.js) saves them as "App Reports" records, which a Zoho rule emails to info@zealverclubs.com at go-live.

const inRange = (from, to) => `between '${q(from)}T00:00:00+05:30' and '${q(to)}T23:59:59+05:30'`;
const ids = list => [...new Set(list.filter(Boolean))].map(id => `'${q(id)}'`).join(", ");
async function byChunks(list, fn) { const out = []; for (let i = 0; i < list.length; i += 50) out.push(...await fn(list.slice(i, i + 50))); return out; }

export async function paymentsReport(from, to) {
  const subs = await coql(`select Member_Name, Plan, Amount, Payment_Cycle, Date, Mode_of_Payment, Payment_ID, Plan_Strat_Date, Plan_End_Date, Allowed_Session_Count, Membership_Type, Created_Time from Subscription where Created_Time ${inRange(from, to)} order by Created_Time asc limit 2000`);
  const memberIds = [...new Set(subs.map(s => s.Member_Name?.id).filter(Boolean))];
  const mobiles = {};
  for (const m of await byChunks(memberIds, c => coql(`select Mobile_Number from Members where id in (${ids(c)}) limit 200`).catch(() => []))) mobiles[m.id] = m.Mobile_Number || "";
  const att = {};
  for (const r of await byChunks(memberIds, c => coql(`select Member_Name, Status, Parent_Id.Date from Subform_1 where Member_Name in (${ids(c)}) limit 2000`).catch(() => [])))
    if (/present/i.test(r.Status || "")) (att[r.Member_Name?.id] ||= []).push(r["Parent_Id.Date"]);
  const rows = subs.filter(s => s.Member_Name?.id).map(s => ({
    member: s.Member_Name.name, memberId: s.Member_Name.id, mobile: mobiles[s.Member_Name.id] || "", amount: Number(s.Amount) || 0,
    plan: s.Plan?.name || "", club: s.Membership_Type?.name || "", cycle: s.Payment_Cycle || "", sessions: Number(s.Allowed_Session_Count) || 0,
    paidOn: s.Date || "", mode: s.Mode_of_Payment || "", paymentId: s.Payment_ID || "", start: s.Plan_Strat_Date || "", end: s.Plan_End_Date || "",
    attended: (att[s.Member_Name.id] || []).filter(d => d && (!s.Plan_Strat_Date || d >= s.Plan_Strat_Date) && (!s.Plan_End_Date || d <= s.Plan_End_Date)).length,
  })).sort((a, b) => (a.paidOn || "").localeCompare(b.paidOn || "") || a.member.localeCompare(b.member));
  return { from, to, rows, total: rows.reduce((s, r) => s + r.amount, 0) };
}

const cell = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// Same columns as the ERP's GST CSV.
export function paymentsCsv(rep) {
  const lines = [["Member Name", "Mobile Number", "Amount", "Plan", "Payment Cycle", "Date of payment", "Mode of payment", "Payment ID"],
    ...rep.rows.map(r => [r.member, r.mobile, r.amount, `${r.plan}${r.sessions ? ` (${r.sessions} sessions)` : ""}`, r.cycle, r.paidOn || "pending", r.mode, r.paymentId]),
    ["Total", "", rep.total, "", "", "", "", ""]];
  return lines.map(l => l.map(cell).join(",")).join("\n");
}

export async function renewalsDue(today = todayIST()) {
  const subs = await coql(`select Member_Name, Plan, Payment_Cycle, Plan_Strat_Date, Plan_End_Date, Pending_Session_Count, Membership_Type from Subscription where Plan_End_Date >= '${addDays(today, -45)}' limit 2000`);
  const latest = {};
  for (const s of subs) { const id = s.Member_Name?.id; if (!id || !s.Plan_Strat_Date) continue; if (!latest[id] || s.Plan_Strat_Date > latest[id].Plan_Strat_Date || (s.Plan_Strat_Date === latest[id].Plan_Strat_Date && s.id > latest[id].id)) latest[id] = s; }
  const due = [];
  for (const s of Object.values(latest)) {
    const cycle = String(s.Payment_Cycle || "").toLowerCase(); let dueOn = null;
    if (cycle === "monthly") dueOn = addDays(s.Plan_Strat_Date, 21);
    else if (cycle === "quarterly") { const d = new Date(s.Plan_Strat_Date + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 2); dueOn = addDays(d.toISOString().slice(0, 10), 21); }
    else if (cycle === "class pass") dueOn = Number(s.Pending_Session_Count) <= 2 ? today : s.Plan_End_Date ? addDays(s.Plan_End_Date, -14) : null;
    if (dueOn && dueOn <= today) due.push({ memberId: s.Member_Name.id, member: s.Member_Name.name, plan: s.Plan?.name || "", club: s.Membership_Type?.name || "", clubId: s.Membership_Type?.id || "",
      cycle: s.Payment_Cycle, start: s.Plan_Strat_Date, end: s.Plan_End_Date, sessionsLeft: s.Pending_Session_Count, dueOn });
  }
  if (!due.length) return [];
  const active = new Set(), mobiles = {}, pending = new Set();
  for (const m of await byChunks(due.map(d => d.memberId), c => coql(`select Mobile_Number, Is_Active from Members where id in (${ids(c)}) limit 200`).catch(() => [])))
    { if (m.Is_Active !== false) active.add(m.id); mobiles[m.id] = m.Mobile_Number || ""; }
  for (const p of await byChunks(due.map(d => d.memberId), c => coql(`select Member from App_Payments where Payment_Status = 'Pending' and Member in (${ids(c)}) limit 200`).catch(() => []))) pending.add(p.Member?.id);
  return due.filter(d => active.has(d.memberId)).map(d => ({ ...d, mobile: mobiles[d.memberId], paymentSent: pending.has(d.memberId) }))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.member.localeCompare(b.member));
}

// Clubs with a class today whose attendance isn't marked yet.
export async function attendanceMissing(date = todayIST()) {
  const classes = (await coql(`select Club, Start_Time, Class_Status from App_Classes where Class_Date = '${q(date)}' limit 50`).catch(() => [])).filter(c => c.Class_Status !== "Cancelled" && c.Club?.id);
  if (!classes.length) return [];
  const marked = new Set((await coql(`select Member_Name from Subform_1 where Parent_Id.Date = '${q(date)}' limit 500`).catch(() => [])).map(r => r.Member_Name?.id));
  const out = [];
  for (const c of classes) {
    const subs = await coql(`select Member_Name from Subscription where Membership_Type = '${q(c.Club.id)}' and Plan_End_Date >= '${q(date)}' and Plan_Strat_Date <= '${q(date)}' limit 500`).catch(() => []);
    if (subs.length && !subs.some(s => marked.has(s.Member_Name?.id))) out.push({ clubId: c.Club.id, club: c.Club.name, time: c.Start_Time || "", members: subs.length });
  }
  return out;
}

// Save a report as an "App Reports" record (one per report and period: running it again updates it).
export async function saveReport({ type, key, from, to, total = null, count = 0, summary, csv = null }) {
  const r = await zpost("/App_Reports/upsert", { data: [{ Name: `${type} · ${from === to ? from : from + " to " + to}`.slice(0, 120), Report_Type: type, Report_Key: key,
    Period_From: from, Period_To: to, Total_Amount: total, Row_Count: count, Summary: String(summary).slice(0, 30000), Report_CSV: csv ? csv.slice(0, 30000) : null }],
    duplicate_check_fields: ["Report_Key"], trigger: ["workflow"] });
  return r.data?.[0]?.details?.id;
}

const rs = n => "₹" + Number(n || 0).toLocaleString("en-IN");
export async function runDailyReports(today = todayIST(), { force = false } = {}) {
  const done = [], dow = new Date(today + "T12:00:00Z").getUTCDay();
  // Attendance reminder (class days, like the ERP's Mon–Thu reminder).
  const missing = await attendanceMissing(today);
  if (missing.length) {
    await saveReport({ type: "Attendance reminder", key: `att-${today}`, from: today, to: today, count: missing.length,
      summary: `Please complete attendance for today's class (${today}):\n` + missing.map(m => `• ${m.club} ${m.time} — ${m.members} members`).join("\n") + "\nMark it in the admin view → Attendance." });
    done.push("attendance reminder");
  }
  if (dow === 1 || force) { // Mondays: last week's payments, and who is due to renew
    const from = addDays(today, -7), to = addDays(today, -1), rep = await paymentsReport(from, to);
    await saveReport({ type: "Weekly payments", key: `week-${from}`, from, to, total: rep.total, count: rep.rows.length, csv: paymentsCsv(rep),
      summary: `Weekly payment report, ${from} to ${to}: ${rep.rows.length} payments, total ${rs(rep.total)}.\n` + rep.rows.map(r => `• ${r.paidOn} ${r.member} — ${rs(r.amount)} ${r.plan} (${r.cycle}) ${r.mode}`).join("\n") });
    const due = await renewalsDue(today);
    await saveReport({ type: "Renewals due", key: `renew-${today}`, from: today, to: today, count: due.length,
      summary: due.length ? `${due.length} members are due to renew:\n` + due.map(d => `• ${d.member} (${d.mobile}) — ${d.plan} ${d.cycle}, ends ${d.end}${d.sessionsLeft != null ? `, ${d.sessionsLeft} sessions left` : ""}${d.paymentSent ? " — payment request sent" : ""}`).join("\n") : "Nobody is due to renew this week." });
    done.push("weekly payments", "renewals due");
  }
  if (today.endsWith("-01") || force) { // 1st of the month: last month's GST report
    const to = addDays(today, -1), from = to.slice(0, 8) + "01", rep = await paymentsReport(from, to);
    await saveReport({ type: "GST", key: `gst-${from.slice(0, 7)}`, from, to, total: rep.total, count: rep.rows.length, csv: paymentsCsv(rep),
      summary: `GST report for ${from.slice(0, 7)}: ${rep.rows.length} payments, total ${rs(rep.total)}. The CSV is in this record (Report CSV).` });
    done.push("GST");
  }
  return done;
}
