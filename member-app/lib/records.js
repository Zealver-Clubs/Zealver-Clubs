import { zpost, coql, q } from "./zoho.js";

// Turns what members do in the app into proper Zoho records the team can see, filter and report on,
// and reads what the team enters (classes, news, photos) for each club.

const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

// ---------- what the team enters, per club ----------
const contentCache = new Map();
export async function clubContent(typeId) {
  if (!typeId) return { schedule: [], news: [], photos: [] };
  const hit = contentCache.get(typeId);
  if (hit && Date.now() - hit.at < 30e3) return hit.data;
  const today = todayIST(), from = addDays(today, -60), to = addDays(today, 90);
  const [classes, news, photos, clubRow] = await Promise.all([
    coql(`select Name, Class_Date, Start_Time, End_Time, Venue, Zoom_Link, Instructor, Health_Talk, Dance_Theme, Activity, What_to_Bring, Class_Status, Practice_Video, Class_Notes from App_Classes where Club = '${q(typeId)}' and Class_Date between '${from}' and '${to}' order by Class_Date asc limit 200`).catch(() => []),
    coql(`select Name, Message, Clubs, Show_From, Show_Until, Emoji from App_News where Show_From <= '${today}' order by Show_From desc limit 50`).catch(() => []),
    coql(`select Name, Clubs, Photo_Link, Caption, Photo_Date from App_Photos where Photo_Date is not null order by Photo_Date desc limit 30`).catch(() => []),
    coql(`select Name from Membership_Type where id = '${q(typeId)}' limit 1`).catch(() => []),
  ]);
  const clubName = clubRow[0]?.Name || "";
  const forClub = list => (list || []).includes("All clubs") || (list || []).includes(clubName);
  const data = {
    schedule: classes.map(c => ({ id: c.id, date: c.Class_Date, start: c.Start_Time, end: c.End_Time, venue: c.Venue, zoom: c.Zoom_Link,
      instructor: c.Instructor, talk: c.Health_Talk, dance: c.Dance_Theme, activity: c.Activity, bring: c.What_to_Bring,
      cancelled: c.Class_Status === "Cancelled", video: c.Practice_Video, notes: c.Class_Notes })),
    news: news.filter(n => forClub(n.Clubs) && (!n.Show_Until || n.Show_Until >= today))
      .map(n => ({ id: n.id, t: n.Name, b: n.Message, e: n.Emoji || "📣", date: n.Show_From })),
    photos: photos.filter(p => forClub(p.Clubs) && p.Photo_Link).map(p => ({ src: driveImage(p.Photo_Link), cap: p.Caption || p.Name, date: p.Photo_Date })),
  };
  contentCache.set(typeId, { at: Date.now(), data });
  return data;
}
export const forgetClubContent = () => contentCache.clear();

// Google Drive share links become direct image links; other links are used as they are.
function driveImage(link) {
  const m = String(link).match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/);
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1000` : link;
}

// ---------- what members do → Zoho records ----------
const ACT_NAMES = { class: "Class", walk: "Walk", practice: "Practice video", stretch: "Stretching / yoga", strength: "Strength", other: "Other" };
const CHALLENGE_NAMES = { walk: "Getting started with walking", dance: "Dance every day", steps: "5,000 steps a day", km100: "100 km challenge", balance: "Steady on your feet", plate: "Colourful plate" };
const CHALLENGE_GOALS = { walk: 7, dance: 14, steps: 7, km100: 100, balance: 14, plate: 21 };

async function upsert(module, key, rows) {
  for (let i = 0; i < rows.length; i += 100) {
    const r = await zpost(`/${module}/upsert`, { data: rows.slice(i, i + 100), duplicate_check_fields: [key], trigger: ["workflow"] });
    (r.data || []).forEach((x, j) => { if (x.status !== "success") console.error(module, "upsert failed", JSON.stringify(x), JSON.stringify(rows[i + j]).slice(0, 200)); });
  }
}

export async function syncRecords(member, oldD = {}, newD = {}, pub = {}) {
  const id = member.id, who = member.name, today = todayIST();
  const tasks = [];

  // "I'm coming" replies, linked to the team's class record when there is one.
  const oldGoing = new Set(oldD.going || []), newGoing = new Set(newD.going || []);
  // Changed replies, plus every upcoming "coming" again (so nothing is missed if an earlier save failed).
  const changed = [...newGoing].filter(d => !oldGoing.has(d) || d >= today).map(d => [d, "Coming"])
    .concat([...oldGoing].filter(d => !newGoing.has(d)).map(d => [d, "Not coming"]));
  if (changed.length) {
    const classes = member.clubTypeId ? await coql(`select Class_Date from App_Classes where Club = '${q(member.clubTypeId)}' and Class_Date in (${changed.map(([d]) => `'${q(d)}'`).join(",")}) limit 50`).catch(() => []) : [];
    const byDate = Object.fromEntries(classes.map(c => [c.Class_Date, c.id]));
    tasks.push(upsert("App_RSVPs", "Reply_Key", changed.map(([d, reply]) => ({
      Name: `${who} · ${d}`, Member: id, Class_Date: d, Reply: reply, Reply_Key: `${id}-${d}`, ...(byDate[d] ? { Class: byDate[d] } : {}) }))));
  }

  // One daily log record per member per day: steps, activities, minutes, practice video.
  const dayOf = (D, d) => JSON.stringify([D.steps?.[d] || 0, D.log?.[d] || null, (D.moved || []).includes(d)]);
  const days = new Set([...Object.keys(newD.steps || {}), ...Object.keys(newD.log || {}), ...(newD.moved || []),
    ...Object.keys(oldD.steps || {}), ...Object.keys(oldD.log || {}), ...(oldD.moved || [])]);
  const logRows = [...days].filter(d => d <= today && dayOf(oldD, d) !== dayOf(newD, d)).map(d => {
    const l = newD.log?.[d] || {};
    return { Name: `${who} · ${d}`, Member: id, Log_Date: d, Steps: Number(newD.steps?.[d] || 0),
      Activities: (l.acts || []).map(a => ACT_NAMES[a]).filter(Boolean), Active_Minutes: Number(l.mins || 0) || null,
      Practice_Video_Done: (newD.moved || []).includes(d), Log_Key: `${id}-${d}` };
  });
  if (logRows.length) tasks.push(upsert("App_Daily_Log", "Log_Key", logRows));

  // Challenges: joined, progress, finished or left.
  const chRows = [];
  for (const [cid, st] of Object.entries(newD.ch || {})) {
    const p = Number(pub.ch?.[cid] || 0), goal = CHALLENGE_GOALS[cid] || null, before = oldD.ch?.[cid];
    chRows.push({ Name: `${who} · ${CHALLENGE_NAMES[cid] || cid}`, Member: id, Challenge: CHALLENGE_NAMES[cid], Challenge_ID: cid, Start_Date: st.start,
      Progress: p, Goal: goal, Entry_Status: goal && p >= goal ? "Finished" : "In progress", Entry_Key: `${id}-${cid}-${st.start}` });
  }
  for (const [cid, st] of Object.entries(oldD.ch || {})) if (!newD.ch?.[cid])
    chRows.push({ Name: `${who} · ${CHALLENGE_NAMES[cid] || cid}`, Member: id, Challenge: CHALLENGE_NAMES[cid], Challenge_ID: cid, Start_Date: st.start, Entry_Status: "Left", Entry_Key: `${id}-${cid}-${st.start}` });
  if (chRows.length) tasks.push(upsert("App_Challenge_Entries", "Entry_Key", chRows));

  const results = await Promise.allSettled(tasks);
  results.forEach(r => { if (r.status === "rejected") console.error("sync failed:", r.reason?.message); });
}

// ---------- messages to the team → App Feedback (or a Lead for referrals) ----------
const TYPES = { session: "Class rating", checkin: "Check-in", feedback: "App feedback", suggest: "Suggestion", suggestion: "Suggestion", survey: "Survey", story: "Story" };
export async function feedbackRecord(member, entry) {
  const type = TYPES[entry.type] || "App feedback";
  const msg = entry.idea || entry.story || entry.improve || entry.wish || entry.quote || "";
  const skip = new Set(["type", "at", "member", "club", "rating", "classDate", "idea", "story", "consent"]);
  const extra = Object.fromEntries(Object.entries(entry).filter(([k, v]) => !skip.has(k) && v !== "" && v != null));
  let classId;
  if (entry.classDate && member.clubTypeId) classId = (await coql(`select id from App_Classes where Club = '${q(member.clubTypeId)}' and Class_Date = '${q(entry.classDate)}' limit 1`).catch(() => []))[0]?.id;
  const rating = Number(entry.rating || entry.overall) || null;
  await zpost("/App_Feedback", { data: [{
    Name: `${type} · ${member.name}${entry.classDate ? " · " + entry.classDate : ""}`.slice(0, 120), Member: member.id, Feedback_Type: type,
    ...(classId ? { Class: classId } : {}), ...(entry.classDate ? { Class_Date: entry.classDate } : {}), ...(rating ? { Rating: Math.min(5, Math.max(1, rating)) } : {}),
    Message: String(msg).slice(0, 30000) || null,
    ...(entry.type === "story" ? { OK_to_Share: entry.consent === "Yes" ? "Yes" : "No" } : {}),
    Feedback_Status: "New", Details: Object.keys(extra).length ? JSON.stringify(extra, null, 1).slice(0, 30000) : null,
  }], trigger: ["workflow"] });
}
