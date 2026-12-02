import crypto from "node:crypto";
import { readJson, send, makeTicket, readTicket } from "../lib/http.js";
import { hasZoho, zget, zpost, zput, zdel, coql, q } from "../lib/zoho.js";
import { todayIST, forgetClubContent } from "../lib/records.js";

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

      case "summary": { // the "Today" screen: next classes per club with who's coming, and what's new
        const today = todayIST(), to = addDays(today, 7);
        const [classes, rsvps, fbNew, refNew] = await Promise.all([
          coql(`select Name, Club, Class_Date, Start_Time, Venue, Class_Status from App_Classes where Class_Date between '${today}' and '${to}' order by Class_Date asc limit 100`),
          coql(`select Member, Class, Class_Date, Reply from App_RSVPs where Class_Date between '${today}' and '${to}' and Reply = 'Coming' limit 2000`).catch(() => []),
          coql(`select Name, Feedback_Type, Rating, Member, Created_Time from App_Feedback where Feedback_Status = 'New' order by Created_Time desc limit 50`).catch(() => []),
          coql(`select Last_Name, Referred_By_Member, Created_Time from Leads where Referred_By_Member is not null and Created_Time >= '${addDays(today, -7)}T00:00:00+05:30' limit 50`).catch(() => []),
        ]);
        return send(res, 200, { admin, today, classes, rsvps: rsvps.map(r => ({ member: r.Member?.name, classId: r.Class?.id, date: r.Class_Date })), newFeedback: fbNew, newReferrals: refNew });
      }
    }
    send(res, 400, { error: "Unknown action" });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String(e.message || e).slice(0, 300) });
  }
}
