import crypto from "node:crypto";
import { readJson, send, makeTicket, readTicket } from "../lib/http.js";
import { hasZoho, zget, zpost, zput, zdel, coql, q, trig, runWorkflows } from "../lib/zoho.js";
import { todayIST, forgetClubContent } from "../lib/records.js";
import { activePlans, createPaymentRequest, markPaid, checkRazorpay, hasRazorpay, notReceived, multiEventDiscount, upiInfo } from "../lib/payments.js";
import { paymentsReport, paymentsCsv, renewalsDue, attendanceMissing, runDailyReports } from "../lib/reports.js";

// The Zealver team's admin view: schedule, who's coming, members and links, news, inbox, challenges, photos.
// Team members sign in with their own PIN, set in the ADMIN_USERS setting as "Name:PIN, Name:PIN".

const admins = () => Object.fromEntries(String(process.env.ADMIN_USERS || "").split(",").map(s => s.trim()).filter(Boolean)
  .map(s => [s.slice(0, s.lastIndexOf(":")).trim(), s.slice(s.lastIndexOf(":") + 1).trim()]).filter(([n, p]) => n && p.length >= 6));
const tries = globalThis.__zealverAdminTries || (globalThis.__zealverAdminTries = new Map());
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const digits = s => String(s || "").replace(/\D/g, "").slice(-10);
const newCode = () => [...crypto.randomBytes(8)].map(b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, "http://x");
    const body = req.method === "POST" ? await readJson(req) : {};
    const action = body.action || url.searchParams.get("view");

    if (action === "login") {
      const ip = String(req.headers["x-forwarded-for"] || "local").split(",")[0];
      const t = tries.get(ip) || { n: 0, at: Date.now() };
      if (Date.now() - t.at > 15 * 60e3) { t.n = 0; t.at = Date.now(); }
      if (t.n >= 8) return send(res, 429, { error: "Too many tries. Wait 15 minutes." });
      const name = Object.entries(admins()).find(([, pin]) => pin.length === String(body.pin || "").length &&
        crypto.timingSafeEqual(Buffer.from(pin), Buffer.from(String(body.pin))))?.[0];
      if (!name) { t.n++; tries.set(ip, t); return send(res, 401, { error: Object.keys(admins()).length ? "Wrong PIN" : "No team PINs are set up yet (ADMIN_USERS)." }); }
      return send(res, 200, { ticket: makeTicket("adm-" + name.replace(/[^A-Za-z0-9 ]/g, "").replace(/ /g, "_"), 30), name });
    }

    const who = readTicket(req);
    if (!who || !who.startsWith("adm-")) return send(res, 401, { error: "signed-out" });
    if (!hasZoho()) return send(res, 400, { error: "Zoho isn't connected (demo mode)." });
    const admin = who.slice(4).replace(/_/g, " ");

    switch (action) {
      case "clubs": {
        const rows = await coql("select Name, Is_Active from Membership_Type where Is_Active = true limit 20");
        return send(res, 200, { admin, clubs: rows.map(r => ({ id: r.id, name: r.Name })) });
      }

      case "week": { // classes for a club between from and from+6, with who's coming
        const club = q(url.searchParams.get("club")), from = q(url.searchParams.get("from") || todayIST()), to = addDays(from, Number(url.searchParams.get("days") || 7) - 1);
        const classes = await coql(`select Name, Class_Date, Start_Time, End_Time, Venue, Zoom_Link, Instructor, Health_Talk, Dance_Theme, Activity, What_to_Bring, Class_Status, Practice_Video, Class_Notes from App_Classes where Club = '${club}' and Class_Date between '${from}' and '${to}' order by Class_Date asc limit 100`);
        const rsvps = await coql(`select Member, Class_Date, Reply, Member.Type_of_Membership from App_RSVPs where Class_Date between '${from}' and '${to}' limit 2000`).catch(() => []);
        const forClub = rsvps.filter(r => !r["Member.Type_of_Membership"] || r["Member.Type_of_Membership"]?.id === club || r["Member.Type_of_Membership"] === club);
        return send(res, 200, { classes, rsvps: forClub.map(r => ({ member: r.Member?.name, date: r.Class_Date, reply: r.Reply })) });
      }

      case "saveClass": {
        const c = body.cls || {};
        const rec = { Name: c.name || `${c.clubName || "Class"} · ${c.date}`, Club: c.club, Class_Date: c.date, Start_Time: c.start, End_Time: c.end, Venue: c.venue,
          Zoom_Link: c.zoom || null, Instructor: c.instructor, Health_Talk: c.talk, Dance_Theme: c.dance, Activity: c.activity, What_to_Bring: c.bring,
          Class_Status: c.cancelled ? "Cancelled" : "Scheduled", Practice_Video: c.video || null, Class_Notes: c.notes };
        if (!rec.Club || !/^\d{4}-\d\d-\d\d$/.test(rec.Class_Date || "")) return send(res, 400, { error: "Club and date are needed." });
        const r = c.id ? await zput(`/App_Classes/${q(c.id)}`, { data: [rec] }) : await zpost("/App_Classes", { data: [rec] });
        forgetClubContent();
        return send(res, 200, { ok: r.data?.[0]?.status === "success", id: r.data?.[0]?.details?.id, error: r.data?.[0]?.message });
      }
      case "deleteClass": { await zdel(`/App_Classes/${q(body.id)}`); forgetClubContent(); return send(res, 200, { ok: true }); }
      case "copyWeek": { // copy one week's classes of a club into the next week (skips days that already have a class)
        const { club, from, to } = body;
        const src = await coql(`select Name, Class_Date, Start_Time, End_Time, Venue, Zoom_Link, Instructor, Health_Talk, Dance_Theme, Activity, What_to_Bring, Class_Status from App_Classes where Club = '${q(club)}' and Class_Date between '${q(from)}' and '${addDays(q(from), 6)}' limit 50`);
        const have = new Set((await coql(`select Class_Date from App_Classes where Club = '${q(club)}' and Class_Date between '${q(to)}' and '${addDays(q(to), 6)}' limit 50`)).map(r => r.Class_Date));
        const shift = Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
        const rows = src.filter(c => c.Class_Status !== "Cancelled").map(c => ({ ...c, Class_Date: addDays(c.Class_Date, shift) })).filter(c => !have.has(c.Class_Date))
          .map(({ id, ...c }) => ({ ...c, Club: club, Name: String(c.Name).replace(/\d{4}-\d\d-\d\d/, c.Class_Date), Class_Status: "Scheduled" }));
        if (rows.length) await zpost("/App_Classes", { data: rows });
        forgetClubContent();
        return send(res, 200, { ok: true, added: rows.length });
      }

      case "members": {
        const list = [];
        for (let page = 1; page <= 5; page++) {
          const r = await zget(`/Members?fields=Name,First_Name,Mobile_Number,Type_of_Membership,Is_Active,App_Code,App_Last_Seen,App_Trial_Class_Date&per_page=200&page=${page}`);
          list.push(...(r.data || [])); if (!r.info?.more_records) break;
        }
        const subs = await coql(`select Member_Name, Plan_End_Date, Plan_Strat_Date, Payment_Cycle, Membership_Type, Pending_Session_Count from Subscription where Plan_End_Date >= '${addDays(todayIST(), -400)}' order by Plan_End_Date desc limit 2000`).catch(() => []);
        const latest = {}; for (const s of subs) { const id = s.Member_Name?.id; if (id && !latest[id]) latest[id] = s; }
        const today = todayIST();
        return send(res, 200, { members: list.map(m => { const s = latest[m.id];
          const status = s && s.Plan_End_Date >= today && m.Is_Active !== false ? "active" : m.App_Trial_Class_Date && m.App_Trial_Class_Date >= addDays(today, -6) ? "trial" : "expired";
          return { id: m.id, name: m.Name, first: m.First_Name, phone: digits(m.Mobile_Number), club: s?.Membership_Type?.name || m.Type_of_Membership?.name || "",
            status, renews: s?.Plan_End_Date || "", plan: s?.Payment_Cycle || "", sessionsLeft: s?.Pending_Session_Count ?? "", code: m.App_Code || "",
            lastSeen: m.App_Last_Seen || "", trial: m.App_Trial_Class_Date || "" }; }) });
      }
      case "memberLink": { const code = newCode(); await zput(`/Members/${q(body.id)}`, { data: [{ App_Code: code }], trigger: [] }); return send(res, 200, { ok: true, code }); }
      case "setTrial": { await zput(`/Members/${q(body.id)}`, { data: [{ App_Trial_Class_Date: body.date || null }], trigger: [] }); return send(res, 200, { ok: true }); }

      case "news": {
        const rows = await coql(`select Name, Message, Clubs, Show_From, Show_Until, Emoji from App_News where Show_From is not null order by Show_From desc limit 100`);
        return send(res, 200, { news: rows });
      }
      case "saveNews": {
        const n = body.news || {};
        const rec = { Name: n.title, Message: n.message, Clubs: n.clubs?.length ? n.clubs : ["All clubs"], Show_From: n.from || todayIST(), Show_Until: n.until || null, Emoji: n.emoji || "📣" };
        if (!rec.Name) return send(res, 400, { error: "A title is needed." });
        const r = n.id ? await zput(`/App_News/${q(n.id)}`, { data: [rec] }) : await zpost("/App_News", { data: [rec] });
        forgetClubContent(); return send(res, 200, { ok: r.data?.[0]?.status === "success", error: r.data?.[0]?.message });
      }
      case "deleteNews": { await zdel(`/App_News/${q(body.id)}`); forgetClubContent(); return send(res, 200, { ok: true }); }

      case "inbox": {
        const [fb, leads] = await Promise.all([
          coql(`select Name, Member, Feedback_Type, Class_Date, Rating, Message, OK_to_Share, Feedback_Status, Details, Created_Time from App_Feedback where Created_Time is not null order by Created_Time desc limit 200`),
          coql(`select Last_Name, First_Name, Mobile, Referred_By_Member, Lead_Status, Created_Time from Leads where Referred_By_Member is not null order by Created_Time desc limit 100`).catch(() => []),
        ]);
        return send(res, 200, { feedback: fb, referrals: leads });
      }
      case "feedbackStatus": { await zput(`/App_Feedback/${q(body.id)}`, { data: [{ Feedback_Status: body.status }], trigger: [] }); return send(res, 200, { ok: true }); }

      case "challenges": {
        const rows = await coql(`select Member, Challenge, Challenge_ID, Start_Date, Progress, Goal, Entry_Status, Modified_Time from App_Challenge_Entries where Start_Date is not null order by Modified_Time desc limit 500`);
        return send(res, 200, { entries: rows });
      }

      case "photos": { return send(res, 200, { photos: await coql("select Name, Clubs, Photo_Link, Caption, Photo_Date from App_Photos where Photo_Date is not null order by Photo_Date desc limit 100") }); }
      case "savePhoto": {
        const p = body.photo || {};
        if (!p.link) return send(res, 400, { error: "A photo link is needed." });
        const r = await zpost("/App_Photos", { data: [{ Name: p.caption || "Class photo", Clubs: p.clubs?.length ? p.clubs : ["All clubs"], Photo_Link: p.link, Caption: p.caption, Photo_Date: p.date || todayIST() }] });
        forgetClubContent(); return send(res, 200, { ok: r.data?.[0]?.status === "success", error: r.data?.[0]?.message });
      }
      case "deletePhoto": { await zdel(`/App_Photos/${q(body.id)}`); forgetClubContent(); return send(res, 200, { ok: true }); }


      // ---------- payments and renewals (replaces the ERP's payment links) ----------
      case "plans": return send(res, 200, { plans: await activePlans(), razorpay: hasRazorpay(), upi: upiInfo(), tiers: [2, 3, 5, 7].map(n => ({ n, pct: multiEventDiscount(n) })) });
      case "createPayment": {
        const b = body.payment || {};
        const appUrl = (req.headers["x-forwarded-proto"] || "https") + "://" + req.headers.host + "/";
        const r = await createPaymentRequest({ memberId: b.memberId, planId: b.planId, planIds: b.planIds, amount: b.amount, start: b.start, link: (b.link || "").trim(), kind: b.kind, by: admin, appUrl });
        return send(res, 200, { ok: true, ...r });
      }
      case "payments": {
        const rows = await coql(`select Name, Member, Plan, Plan_IDs, Payment_Kind, Amount, Start_Date, Payment_Link, Razorpay_Link_ID, Payment_Status, Paid_On, Payment_Mode, Payment_Reference, Subscription_Created, Requested_By, Team_Check, Member_Says_Paid, Member_Payment_Note, Created_Time from App_Payments where Created_Time is not null order by Created_Time desc limit 200`);
        for (const p of rows.filter(x => x.Payment_Status === "Pending" && x.Razorpay_Link_ID).slice(0, 10)) await checkRazorpay(p).catch(() => {});
        return send(res, 200, { payments: rows, razorpay: hasRazorpay(), upi: upiInfo() });
      }
      case "markPaid": return send(res, 200, { ok: true, ...(await markPaid(body.id, { mode: body.mode, reference: body.reference, paidOn: body.paidOn })) });
      case "moneyReceived": { await zput(`/App_Payments/${q(body.id)}`, { data: [{ Team_Check: "Received" }], trigger: [] }); return send(res, 200, { ok: true }); }
      case "notReceived": return send(res, 200, { ok: true, ...(await notReceived(body.id)) });
      case "cancelPayment": { await zput(`/App_Payments/${q(body.id)}`, { data: [{ Payment_Status: "Cancelled" }], trigger: [] }); return send(res, 200, { ok: true }); }

      // ---------- new member (replaces the ERP's membership form) ----------
      case "newMember": {
        const m = body.member || {};
        const phone = String(m.phone || "").replace(/\D/g, "").slice(-10);
        if (!m.first || phone.length !== 10 || !m.club) return send(res, 400, { error: "First name, a 10-digit mobile number and a club are needed." });
        const dup = await coql(`select Name from Members where Mobile_Number like '%${phone}' limit 1`);
        if (dup.length) return send(res, 409, { error: `This number already belongs to ${dup[0].Name}.` });
        const rec = { Name: [m.first, m.last].filter(Boolean).join(" "), First_Name: m.first, Last_Name: m.last || null, Mobile_Number: "+91" + phone,
          Email: m.email || null, Date_of_Birth: m.dob || null, Gender: m.gender || null, Type_of_Membership: m.club, Is_Active: true,
          Emergency_Contact_Name: m.emName || null, Emergency_Contact_Phone: m.emPhone ? "+91" + String(m.emPhone).replace(/\D/g, "").slice(-10) : null,
          Emergency_Contact_Relationship: m.emRel || null, Address: m.address || null, Source: m.source || null, Source_Details: m.sourceDetails || null,
          Are_you_a_member_of_The_Classique_Club: m.classique || null, App_Trial_Class_Date: m.trial || null, App_Code: newCode(),
          Media_Consent: m.mediaConsent || null };
        const r = await zpost("/Members", { data: [rec], trigger: trig() });
        const id = r.data?.[0]?.details?.id;
        if (!id) return send(res, 400, { error: r.data?.[0]?.message || "Not saved" });
        return send(res, 200, { ok: true, id, code: rec.App_Code });
      }

      // ---------- attendance (replaces the ERP's attendance screen) ----------
      case "attendanceList": { // members of a club with a subscription running on that date, who said "coming", staff, and what's already marked
        const club = q(url.searchParams.get("club")), date = q(url.searchParams.get("date") || todayIST());
        const [subs, rsvps, staff, marked] = await Promise.all([
          coql(`select Member_Name, Plan_Strat_Date, Plan_End_Date, Pending_Session_Count, Allowed_Session_Count, Payment_Cycle from Subscription where Membership_Type = '${club}' and Plan_End_Date >= '${date}' limit 500`),
          coql(`select Member, Reply from App_RSVPs where Class_Date = '${date}' limit 500`).catch(() => []),
          coql("select Name, Staff_Left from HR where Name is not null limit 100").catch(() => []),
          coql(`select Member_Name, Status, Parent_Id from Subform_1 where Parent_Id.Date = '${date}' limit 500`).catch(() => []),
        ]);
        const coming = new Set(rsvps.filter(r => r.Reply === "Coming").map(r => r.Member?.id));
        const seen = {}; for (const s of subs) { const id = s.Member_Name?.id; if (!id || (s.Plan_Strat_Date && s.Plan_Strat_Date > date)) continue; if (!seen[id] || s.Plan_End_Date < seen[id].end) seen[id] = { id, name: s.Member_Name.name, end: s.Plan_End_Date, left: s.Pending_Session_Count, allowed: s.Allowed_Session_Count, subId: s.id }; }
        const already = Object.fromEntries(marked.map(m => [m.Member_Name?.id, m.Status]));
        return send(res, 200, { members: Object.values(seen).sort((a, b) => a.name.localeCompare(b.name)).map(m => ({ ...m, coming: coming.has(m.id), marked: already[m.id] || null })),
          staff: staff.filter(s => s.Staff_Left !== true).map(s => ({ id: s.id, name: s.Name })), alreadySaved: marked.length > 0 });
      }
      case "saveAttendance": {
        const { date, present = [], absent = [], staff = [], trials = [] } = body;
        if (!/^\d{4}-\d\d-\d\d$/.test(date || "") || !present.length) return send(res, 400, { error: "Pick a date and mark at least one member present." });
        const marked = await coql(`select Member_Name from Subform_1 where Parent_Id.Date = '${q(date)}' limit 500`).catch(() => []);
        const done = new Set(marked.map(m => m.Member_Name?.id));
        const p = present.filter(x => !done.has(x.id)), a = absent.filter(x => !done.has(x.id));
        if (!p.length && !a.length) return send(res, 409, { error: "Attendance for these members is already saved for this date." });
        const trialIds = [];
        for (const t of trials) { // walk-in trial class: becomes a member record with today's trial date
          const ph = String(t.phone || "").replace(/\D/g, "").slice(-10); if (!t.first || ph.length !== 10) continue;
          const r = await zpost("/Members", { data: [{ Name: [t.first, t.last].filter(Boolean).join(" "), First_Name: t.first, Last_Name: t.last || null, Mobile_Number: "+91" + ph, Type_of_Membership: body.club, Source: "Demo", App_Trial_Class_Date: date, App_Code: newCode(), Is_Active: true }], trigger: trig() });
          const id = r.data?.[0]?.details?.id; if (id) trialIds.push(id);
        }
        const rec = { Date: date, Subform_1: [...p.map(x => ({ Member_Name: x.id, Status: "Present" })), ...a.map(x => ({ Member_Name: x.id, Status: "Absent" })), ...trialIds.map(id => ({ Member_Name: id, Status: "Present" }))],
          Staff_Attendance: staff.map(id => ({ Staff_Name: id, Status: "Present" })) };
        const r = await zpost("/Attendance", { data: [rec], trigger: trig() });
        if (r.data?.[0]?.status !== "success") return send(res, 400, { error: r.data?.[0]?.message || "Not saved" });
        if (!runWorkflows()) { // the practice copy: deduct one session per member present ourselves (live Zoho does it with its own rule)
          for (const x of p) if (x.subId && x.left !== "" && x.left != null) await zput(`/Subscription/${q(x.subId)}`, { data: [{ Pending_Session_Count: String(Math.max(0, Number(x.left) - 1)) }], trigger: [] }).catch(() => {});
        }
        return send(res, 200, { ok: true, present: p.length, absent: a.length, trials: trialIds.length });
      }

      // ---------- staff (the Zoho HR list used for staff attendance) ----------
      case "staff": return send(res, 200, { staff: await coql("select Name, Phone, Email, Staff_Role, Staff_Left from HR where Name is not null order by Name asc limit 200") });
      case "saveStaff": {
        const s = body.staff || {};
        if (!String(s.name || "").trim()) return send(res, 400, { error: "Type the staff member's name." });
        const ph = String(s.phone || "").replace(/\D/g, "").slice(-10);
        const rec = { Name: String(s.name).trim(), Phone: ph ? "+91" + ph : null, Email: s.email || null, Staff_Role: s.role || null, Staff_Left: !!s.left };
        const r = s.id ? await zput(`/HR/${q(s.id)}`, { data: [rec], trigger: [] }) : await zpost("/HR", { data: [rec], trigger: [] });
        if (r.data?.[0]?.status !== "success") return send(res, 400, { error: r.data?.[0]?.message || "Not saved" });
        return send(res, 200, { ok: true, id: r.data[0].details.id });
      }

      // ---------- reports (the ERP's weekly payment, renewal, GST and attendance reminder reports) ----------
      case "report": {
        const from = url.searchParams.get("from"), to = url.searchParams.get("to");
        if (!/^\d{4}-\d\d-\d\d$/.test(from || "") || !/^\d{4}-\d\d-\d\d$/.test(to || "")) return send(res, 400, { error: "Pick the dates." });
        const rep = await paymentsReport(from, to);
        return send(res, 200, { ...rep, csv: paymentsCsv(rep) });
      }
      case "renewals": return send(res, 200, { due: await renewalsDue() });
      case "savedReports": return send(res, 200, { reports: await coql("select Name, Report_Type, Period_From, Period_To, Total_Amount, Row_Count, Summary, Report_CSV, Modified_Time from App_Reports where Report_Type is not null order by Modified_Time desc limit 30").catch(() => []) });
      case "runReports": return send(res, 200, { ok: true, done: await runDailyReports(todayIST(), { force: true }) });

      case "summary": { // the "Today" screen: next classes per club with who's coming, and what's new
        const today = todayIST(), to = addDays(today, 7);
        const [classes, rsvps, fbNew, refNew, toCheck, noAttendance] = await Promise.all([
          coql(`select Name, Club, Class_Date, Start_Time, Venue, Class_Status from App_Classes where Class_Date between '${today}' and '${to}' order by Class_Date asc limit 100`),
          coql(`select Member, Class, Class_Date, Reply from App_RSVPs where Class_Date between '${today}' and '${to}' and Reply = 'Coming' limit 2000`).catch(() => []),
          coql(`select Name, Feedback_Type, Rating, Member, Created_Time from App_Feedback where Feedback_Status = 'New' order by Created_Time desc limit 50`).catch(() => []),
          coql(`select Last_Name, Referred_By_Member, Created_Time from Leads where Referred_By_Member is not null and Created_Time >= '${addDays(today, -7)}T00:00:00+05:30' limit 50`).catch(() => []),
          coql("select Member, Amount from App_Payments where Team_Check = 'To check' limit 100").catch(() => []),
          attendanceMissing(today).catch(() => []),
        ]);
        return send(res, 200, { admin, today, classes, rsvps: rsvps.map(r => ({ member: r.Member?.name, classId: r.Class?.id, date: r.Class_Date })), newFeedback: fbNew, newReferrals: refNew, toCheck: toCheck.length, noAttendance });
      }
    }
    send(res, 400, { error: "Unknown action" });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String(e.message || e).slice(0, 300) });
  }
}
