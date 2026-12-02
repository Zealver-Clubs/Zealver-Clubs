import { hasZoho, zget, zput, zpost, coql, q, trig } from "./zoho.js";
import { clubContent, syncRecords, feedbackRecord } from "./records.js";
import { memberPayments } from "./payments.js";

// Everything about one member that the app needs, read from Zoho (or from the demo list when Zoho isn't set up).

const DAY = 864e5;
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);

const clubOf = name => {
  const n = String(name || "").toLowerCase();
  if (n.includes("online")) return "online";
  if (n.includes("sobo") || n.includes("south")) return "south";
  return "andheri";
};
const TYPE_LABEL = { Monthly: "Monthly membership", Quarterly: "Three-month membership", "Half-yearly": "Six-month membership",
  Yearly: "Yearly membership", "Class Pass": "Class pass", Once: "Event pass" };
const firstName = full => { const w = String(full || "").trim().split(/\s+/)[0] || ""; return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); };

// ---------- demo mode (no Zoho keys): the same test members as the prototype ----------
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const DEMO = () => {
  const now = Date.now();
  return {
    d1: { phone: "9000000001", code: "ZA1", name: "Asha (test member)", club: "andheri", type: "Monthly membership", start: iso(now - 20 * DAY), end: iso(now + 11 * DAY), since: "2025-06-10", status: "active" },
    d2: { phone: "9000000002", code: "ZO2", name: "Meera (test member)", club: "online", type: "Three-month membership", start: iso(now - 50 * DAY), end: iso(now + 41 * DAY), since: "2026-03-02", status: "active" },
    d3: { phone: "9000000003", code: "ZS3", name: "Rekha (test member)", club: "south", type: "Event pass", start: iso(now - 30 * DAY), end: iso(now + 33 * DAY), since: "2026-08-17", status: "active" },
    d9: { phone: "9000000009", code: "ZX9", name: "Sunita (test member)", club: "andheri", type: "Monthly membership", start: iso(now - 40 * DAY), end: iso(now - 9 * DAY), since: "2025-11-20", status: "expired" },
    d7: { phone: "9000000007", code: "ZT7", name: "Kavita (trial)", club: "andheri", type: "Trial pass", start: iso(now - DAY), trialDate: nextTueThu(iso(now)), end: iso(now + 6 * DAY), since: iso(now - DAY), status: "trial" },
    d8: { phone: "9000000008", code: "ZT8", name: "Lata (trial ended)", club: "andheri", type: "Trial pass", start: iso(now - 12 * DAY), trialDate: iso(now - 10 * DAY), end: iso(now - 3 * DAY), since: iso(now - 12 * DAY), status: "trial" },
  };
};
function nextTueThu(from) { let d = from; for (let i = 0; i < 8; i++) { const w = new Date(d + "T12:00:00Z").getUTCDay(); if (w === 2 || w === 4) return d; d = addDays(d, 1); } return from; }
const demoStore = globalThis.__zealverDemo || (globalThis.__zealverDemo = { data: {} });

// ---------- find a member to sign in ----------
const digits = s => String(s || "").replace(/\D/g, "").slice(-10);

export async function findMemberId({ code, phone }) {
  if (!hasZoho()) {
    const all = DEMO();
    const hit = Object.entries(all).find(([, m]) => (code && m.code === String(code).toUpperCase()) || (phone && m.phone === digits(phone)));
    return hit ? hit[0] : null;
  }
  if (code) {
    const rows = await coql(`select id from Members where App_Code = '${q(code)}' limit 2`);
    return rows.length === 1 ? rows[0].id : null;
  }
  const p = digits(phone);
  if (p.length !== 10) return null;
  const rows = await coql(`select id, Mobile_Number from Members where Mobile_Number like '%${p}' limit 5`);
  const exact = rows.filter(r => digits(r.Mobile_Number) === p);
  return exact.length ? exact[0].id : null;
}

// ---------- load one member ----------
let eventsCache = { at: 0, list: null };
async function southEvents() {
  if (eventsCache.list && Date.now() - eventsCache.at < 10 * 60e3) return eventsCache.list;
  const rows = await coql("select Name, Payment_Cycle, Membership_type from Plans_Module where Payment_Cycle = 'Once' limit 200");
  const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const today = todayIST(), year = Number(today.slice(0, 4)), out = {};
  for (const r of rows) {
    if (clubOf(r.Membership_type?.name) !== "south") continue;
    const m = String(r.Name).match(/^(\d{1,2})\s+([A-Za-z]+)\s*[–-]\s*(.+)$/);
    if (!m) continue;
    const mi = months.indexOf(m[2].toLowerCase());
    if (mi < 0) continue;
    // Event names have no year: pick the year that puts the date closest to today.
    let best = null;
    for (const y of [year - 1, year, year + 1]) {
      const d = `${y}-${String(mi + 1).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
      if (!best || Math.abs(Date.parse(d) - Date.parse(today)) < Math.abs(Date.parse(best) - Date.parse(today))) best = d;
    }
    out[best] = m[3].replace(/^FREE\s+/i, "").trim();
  }
  // The app reads the dates in order, so store them sorted (Zoho returns plans in any order).
  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
  eventsCache = { at: Date.now(), list: sorted };
  return sorted;
}

export async function loadMember(id) {
  const today = todayIST();
  if (!hasZoho()) {
    const m = DEMO()[id];
    if (!m) return null;
    return { id, ...m, first: m.name.split(/[\s(]/)[0], attendedDates: [], demo: true, appData: demoStore.data[id] || null };
  }
  const rec = (await zget(`/Members/${q(id)}?fields=Name,First_Name,Last_Name,Type_of_Membership,Is_Active,App_Data,App_Trial_Class_Date,Created_Time`)).data?.[0];
  if (!rec) return null;
  const subs = await coql(`select Plan_Strat_Date, Plan_End_Date, Payment_Cycle, Membership_Type, Pending_Session_Count, Allowed_Session_Count, Plan from Subscription where Member_Name = '${q(id)}' order by Plan_End_Date desc limit 20`);
  const current = subs.find(s => s.Plan_End_Date && s.Plan_End_Date >= today && (!s.Plan_Strat_Date || s.Plan_Strat_Date <= addDays(today, 31)));
  const latest = current || subs[0];
  const since = subs.map(s => s.Plan_Strat_Date).filter(Boolean).sort()[0] || String(rec.Created_Time || "").slice(0, 10);
  const clubName = latest?.Membership_Type?.name || rec.Type_of_Membership?.name;

  let status = current ? "active" : "expired", start = latest?.Plan_Strat_Date || since, end = latest?.Plan_End_Date || "", type = TYPE_LABEL[latest?.Payment_Cycle] || "Membership", trialDate;
  if (!current && rec.App_Trial_Class_Date && rec.App_Trial_Class_Date >= (latest?.Plan_End_Date || "")) {
    // Trial pass: the app is open from a week before the trial class until 6 days after it.
    status = "trial"; type = "Trial pass"; trialDate = rec.App_Trial_Class_Date;
    start = addDays(trialDate, -7); end = addDays(trialDate, 6);
  }
  if (rec.Is_Active === false && status === "active") status = "expired";
  if (!subs.length && status === "expired") status = "new"; // joined, first payment not made yet

  let attendedDates = [];
  try {
    const rows = await coql(`select Status, Parent_Id.Date from Subform_1 where Member_Name = '${q(id)}' limit 300`);
    attendedDates = [...new Set(rows.filter(r => /present/i.test(r.Status || "")).map(r => r["Parent_Id.Date"]).filter(Boolean))].sort();
  } catch { /* attendance is a nice-to-have; the app still works without it */ }

  let appData = null;
  try { appData = rec.App_Data ? JSON.parse(rec.App_Data) : null; } catch { appData = null; }

  const club = clubOf(clubName), clubTypeId = latest?.Membership_Type?.id || rec.Type_of_Membership?.id || null;
  const content = await clubContent(clubTypeId).catch(e => { console.error(e); return { schedule: [], news: [], photos: [] }; });
  return {
    id, name: rec.Name || [rec.First_Name, rec.Last_Name].filter(Boolean).join(" "), first: firstName(rec.First_Name || rec.Name),
    club, type, start, end, since, status, trialDate,
    sessionsLeft: latest?.Pending_Session_Count != null ? Number(latest.Pending_Session_Count) : null,
    sessionsTotal: latest?.Allowed_Session_Count != null ? Number(latest.Allowed_Session_Count) : null,
    attendedDates, appData, clubTypeId, ...content,
    payments: await memberPayments(id).catch(e => { console.error(e); return []; }),
    events: club === "south" ? await southEvents() : undefined,
  };
}

// ---------- save what the member does in the app ----------
export async function saveAppData(id, data) {
  const json = JSON.stringify(data);
  if (json.length > 30000) throw new Error("App data too large");
  if (!hasZoho()) { demoStore.data[id] = data; return; }
  const before = await loadMember(id);
  const now = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 19) + "+05:30";
  await zput(`/Members/${q(id)}`, { data: [{ App_Data: json, App_Last_Seen: now }], trigger: [] });
  // Each change also becomes its own record: I'm coming, daily log, challenge entries.
  if (before) await syncRecords(before, before.appData?.d || {}, data.d || {}, data.pub || {});
}

// ---------- who else is doing each challenge (first names and clubs only) ----------
let crewCache = { at: 0, rows: null };
export async function challengeCrews(excludeId) {
  let rows;
  if (!hasZoho()) {
    rows = Object.entries(demoStore.data).map(([id, d]) => ({ id, first: DEMO()[id]?.name.split(/[\s(]/)[0], club: DEMO()[id]?.club, pub: d?.pub }));
  } else {
    if (!crewCache.rows || Date.now() - crewCache.at > 60e3) {
      const list = (await zget("/Members?fields=First_Name,Name,Type_of_Membership,App_Data&per_page=200")).data || [];
      crewCache = { at: Date.now(), rows: list.filter(r => r.App_Data).map(r => {
        let pub = null; try { pub = JSON.parse(r.App_Data).pub; } catch {}
        return { id: r.id, first: firstName(r.First_Name || r.Name), club: clubOf(r.Type_of_Membership?.name), pub };
      }) };
    }
    rows = crewCache.rows;
  }
  const out = {};
  rows.forEach((r, i) => {
    if (r.id === excludeId || !r.pub?.ch) return;
    for (const [cid, p] of Object.entries(r.pub.ch)) (out[cid] ||= []).push({ id: "c" + i, name: r.first, club: r.club, p: Number(p) || 0, seed: hash(r.id) % 97 });
  });
  return out;
}
const hash = t => [...String(t)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

// ---------- messages to the Zealver team ----------
export async function sendToTeam(id, member, entry) {
  const type = String(entry.type || "message").slice(0, 30);
  const lines = Object.entries(entry).filter(([k, v]) => !["type", "at", "member", "club"].includes(k) && v !== "" && v != null)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v).slice(0, 2000)}`);
  if (!hasZoho()) { (demoStore.messages ||= []).push({ id, type, lines }); return; }
  if (type === "referral") {
    await zpost("/Leads", { data: [{
      Last_Name: String(entry.friendName || "Friend").slice(0, 80), Mobile: digits(entry.friendPhone),
      Lead_Source: "External Referral", Referred_By_Member: id,
      Description: `Referred by ${member.name} through the member app. She has checked that we may contact her friend.`,
    }], trigger: trig() });
    return;
  }
  await feedbackRecord(member, entry);
}
