// Zealver admin view: the team manages what members see in the app. Everything is read from and saved to Zoho.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") n.className = v; else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
    return n;
  };
  const KEY = "zealver-admin";
  let A = JSON.parse(localStorage.getItem(KEY) || "{}");
  const save = () => localStorage.setItem(KEY, JSON.stringify(A));
  const toast = t => { document.querySelector(".toast")?.remove(); const n = h("div", { class: "toast", role: "status", text: t }); document.body.append(n); setTimeout(() => n.remove(), 2600); };

  const DAY = 864e5;
  const iso = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const add = (d, n) => iso(Date.parse(d + "T12:00:00") + n * DAY);
  const monday = d => { const x = new Date(d + "T12:00:00"); return add(d, -((x.getDay() + 6) % 7)); };
  const fmt = (d, o) => d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("en-IN", o || { weekday: "short", day: "numeric", month: "short" }) : "";
  const today = iso(Date.now());

  async function api(path, body) {
    const r = await fetch("/api/admin" + path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", ...(A.ticket ? { Authorization: "Bearer " + A.ticket } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let d = {}; try { d = await r.json(); } catch {}
    if (r.status === 401 && A.ticket) { A = {}; save(); render(); }
    if (!r.ok) throw new Error(d.error || "Something went wrong");
    return d;
  }

  // Usual class details per club, so a new class needs only a date.
  const DEFAULTS = name => /online/i.test(name) ? { start: "4:00 PM", end: "5:00 PM", venue: "Live on Zoom, from home", days: [2, 4] }
    : /sobo|south/i.test(name) ? { start: "5:00 PM", end: "6:00 PM", venue: "Assembly Hall, Sundatta High School, Tardeo", days: [] }
    : { start: "11:00 AM", end: "1:00 PM", venue: "Yoga Room, The Classique Club", days: [2, 4] };
  const CLUB_TAGS = ["All clubs", "Andheri Classique Club", "Online", "SoBo"];

  let CLUBS = [], tab = "today", weekFrom = monday(today), clubId = null, badge = { inbox: 0 };
  const clubName = id => CLUBS.find(c => c.id === id)?.name || "";
  const view = () => $("#view");

  // ---------- shell ----------
  function render() {
    const root = $("#root"); root.replaceChildren();
    if (!A.ticket) return root.append(login());
    const T = [["today", "Today"], ["schedule", "Schedule"], ["members", "Members & links"], ["news", "News"], ["inbox", "Inbox"], ["challenges", "Challenges"], ["photos", "Photos"]];
    root.append(h("header", {}, h("span", { class: "brand", text: "Zealver admin" }), h("span", { class: "tag", text: "TEST · practice copy of Zoho" }),
      h("nav", {}, T.map(([k, l]) => h("button", { "aria-current": tab === k ? "page" : null, onclick: () => { tab = k; render(); } }, l, k === "inbox" && badge.inbox ? h("b", { text: String(badge.inbox) }) : null))),
      h("span", { class: "muted", text: A.name }), h("button", { class: "btn soft sm", onclick: () => { A = {}; save(); render(); } }, "Sign out")),
      h("main", { id: "view" }, h("p", { class: "muted", text: "Loading…" })));
    ({ today: showToday, schedule: showSchedule, members: showMembers, news: showNews, inbox: showInbox, challenges: showChallenges, photos: showPhotos })[tab]()
      .catch(e => view().replaceChildren(h("div", { class: "card" }, h("strong", { text: "Couldn't load" }), h("p", { class: "muted", text: e.message }))));
  }
  function login() {
    const pin = h("input", { type: "password", inputmode: "numeric", autocomplete: "current-password", placeholder: "Your team PIN" }), err = h("p", { class: "muted", role: "alert" });
    const go = async () => { err.textContent = "Checking…"; try { const r = await api("", { action: "login", pin: pin.value.trim() }); A = { ticket: r.ticket, name: r.name }; save(); await loadClubs(); render(); } catch (e) { err.textContent = e.message; } };
    pin.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    return h("div", { class: "card login" }, h("h1", { text: "Zealver admin" }), h("p", { class: "muted", text: "For the Zealver team. Sign in with your own PIN." }),
      h("label", { class: "field" }, h("span", { text: "Team PIN" }), pin), h("button", { class: "btn", onclick: go }, "Sign in"), err);
  }
  async function loadClubs() { const r = await api("?view=clubs"); CLUBS = r.clubs; if (!clubId || !CLUBS.find(c => c.id === clubId)) clubId = CLUBS[0]?.id; }

  // ---------- Today: next 7 days of classes with who's coming, and what's new ----------
  async function showToday() {
    const r = await api("?view=summary");
    badge.inbox = r.newFeedback.length + r.newReferrals.length;
    const comingFor = c => r.rsvps.filter(x => x.classId === c.id || (!x.classId && x.date === c.Class_Date));
    view().replaceChildren(
      h("h1", { text: `Hello ${A.name} 👋` }),
      h("div", { class: "grid" },
        h("div", { class: "card" }, h("span", { class: "muted", text: "New in the inbox" }), h("span", { class: "big", text: String(r.newFeedback.length) }),
          h("button", { class: "btn soft sm", onclick: () => { tab = "inbox"; render(); } }, "Open inbox")),
        h("div", { class: "card" }, h("span", { class: "muted", text: "New referrals this week" }), h("span", { class: "big", text: String(r.newReferrals.length) })),
        h("div", { class: "card" }, h("span", { class: "muted", text: "Classes in the next 7 days" }), h("span", { class: "big", text: String(r.classes.filter(c => c.Class_Status !== "Cancelled").length) }),
          h("button", { class: "btn soft sm", onclick: () => { tab = "schedule"; render(); } }, "Open schedule"))),
      h("h2", { text: "Who's coming" }),
      r.classes.length ? h("div", { class: "grid" }, r.classes.map(c => { const who = comingFor(c);
        return h("div", { class: "card" }, h("div", { class: "row sp" }, h("strong", { text: `${fmt(c.Class_Date)} · ${c.Start_Time || ""}` }), h("span", { class: "chip " + (c.Class_Status === "Cancelled" ? "red" : "green"), text: c.Class_Status === "Cancelled" ? "Cancelled" : `${who.length} coming` })),
          h("div", { class: "muted", text: `${c.Club?.name || ""} · ${c.Venue || ""}` }), who.length ? h("div", { class: "names", text: who.map(x => x.member).join(", ") }) : null); }))
        : h("div", { class: "card" }, h("p", { text: "No classes in the schedule for the next 7 days." }), h("button", { class: "btn", onclick: () => { tab = "schedule"; render(); } }, "Add this week's classes")));
    render.badgeOnly?.();
  }

  // ---------- Schedule ----------
  async function showSchedule() {
    if (!CLUBS.length) await loadClubs();
    const r = await api(`?view=week&club=${clubId}&from=${weekFrom}`);
    const days = [...Array(7)].map((_, i) => add(weekFrom, i)), def = DEFAULTS(clubName(clubId));
    const fill = async () => {
      const want = days.filter(d => def.days.includes(new Date(d + "T12:00:00").getDay()) && !r.classes.some(c => c.Class_Date === d));
      if (!want.length) return toast("This week already has its regular classes.");
      for (const d of want) await api("", { action: "saveClass", cls: { club: clubId, clubName: clubName(clubId), date: d, start: def.start, end: def.end, venue: def.venue } });
      toast(`Added ${want.length} class${want.length > 1 ? "es" : ""}`); showSchedule();
    };
    const copy = async () => { const x = await api("", { action: "copyWeek", club: clubId, from: add(weekFrom, -7), to: weekFrom }); toast(x.added ? `Copied ${x.added} class${x.added > 1 ? "es" : ""} from last week` : "Nothing new to copy"); showSchedule(); };
    view().replaceChildren(
      h("div", { class: "row sp" }, h("h1", { text: "Schedule" }),
        h("div", { class: "row" }, h("select", { "aria-label": "Club", onchange: e => { clubId = e.target.value; showSchedule(); } }, CLUBS.map(c => h("option", { value: c.id, selected: c.id === clubId ? true : null }, c.name))))),
      h("div", { class: "row sp" },
        h("div", { class: "row" }, h("button", { class: "btn soft sm", onclick: () => { weekFrom = add(weekFrom, -7); showSchedule(); } }, "‹ Previous week"),
          h("strong", { text: `${fmt(weekFrom, { day: "numeric", month: "short" })} – ${fmt(add(weekFrom, 6), { day: "numeric", month: "short", year: "numeric" })}` }),
          h("button", { class: "btn soft sm", onclick: () => { weekFrom = add(weekFrom, 7); showSchedule(); } }, "Next week ›"),
          weekFrom !== monday(today) ? h("button", { class: "btn line sm", onclick: () => { weekFrom = monday(today); showSchedule(); } }, "This week") : null),
        h("div", { class: "row" }, def.days.length ? h("button", { class: "btn line sm", onclick: fill }, "＋ Add regular Tue & Thu classes") : null,
          h("button", { class: "btn line sm", onclick: copy }, "Copy last week's plan"))),
      h("div", { class: "grid" }, days.map(d => {
        const cls = r.classes.filter(c => c.Class_Date === d);
        return h("div", { class: "day" }, h("div", { class: "row sp" }, h("strong", { text: fmt(d, { weekday: "long", day: "numeric", month: "short" }) }),
            h("button", { class: "btn soft sm", onclick: () => classForm({ date: d, start: def.start, end: def.end, venue: def.venue }) }, "＋ Add")),
          cls.map(c => { const who = r.rsvps.filter(x => x.date === d && x.reply === "Coming");
            return h("div", { class: "cls" + (c.Class_Status === "Cancelled" ? " cancelled" : "") },
              h("div", { class: "row sp" }, h("strong", { text: `${c.Start_Time || ""}${c.End_Time ? "–" + c.End_Time : ""}` }),
                c.Class_Status === "Cancelled" ? h("span", { class: "chip red", text: "Cancelled" }) : h("span", { class: "chip green", text: `${who.length} coming` })),
              h("div", { class: "muted", text: c.Venue || "" }),
              c.Health_Talk ? h("div", { text: "🗣️ " + c.Health_Talk }) : null, c.Dance_Theme ? h("div", { text: "🎵 " + c.Dance_Theme }) : null,
              c.Activity ? h("div", { text: "🎨 " + c.Activity }) : null, c.Instructor ? h("div", { class: "muted", text: "With " + c.Instructor }) : null,
              who.length ? h("div", { class: "names", text: "Coming: " + who.map(x => x.member).join(", ") }) : null,
              h("div", { class: "row" }, h("button", { class: "btn soft sm", onclick: () => classForm(fromZoho(c)) }, "Edit"))); }));
      })));
  }
  const fromZoho = c => ({ id: c.id, date: c.Class_Date, start: c.Start_Time, end: c.End_Time, venue: c.Venue, zoom: c.Zoom_Link, instructor: c.Instructor, talk: c.Health_Talk,
    dance: c.Dance_Theme, activity: c.Activity, bring: c.What_to_Bring, cancelled: c.Class_Status === "Cancelled", video: c.Practice_Video, notes: c.Class_Notes });
  function classForm(c) {
    const f = {}; const inp = (k, label, type = "text", ph = "") => h("label", { class: "field" }, h("span", { text: label }), f[k] = h("input", { type, value: c[k] || "", placeholder: ph }));
    const cancelled = h("input", { type: "checkbox", checked: c.cancelled ? true : null });
    const dlg = h("dialog", {}, h("div", { class: "in" }, h("h2", { text: c.id ? "Edit class" : "Add a class" }), h("p", { class: "muted", text: clubName(clubId) }),
      h("div", { class: "form" }, inp("date", "Date", "date"), inp("start", "Start time", "text", "11:00 AM"), inp("end", "End time", "text", "1:00 PM"),
        h("div", { class: "wide" }, inp("venue", "Venue")), inp("zoom", "Zoom link (online)", "url", "https://zoom.us/j/…"), inp("instructor", "Instructor"),
        inp("talk", "Health talk"), inp("dance", "Dance theme"), inp("activity", "Activity"),
        h("div", { class: "wide" }, inp("bring", "What to bring (separate with commas)", "text", "Water bottle, Comfortable shoes")),
        h("div", { class: "wide" }, inp("video", "Practice video for that day (YouTube link)", "url")),
        h("label", { class: "field wide" }, h("span", { text: "Note for members (optional)" }), f.notes = h("textarea", { rows: 2 }, c.notes || "")),
        h("label", { class: "row wide" }, cancelled, "This class is cancelled (members will see no class that day)")),
      h("div", { class: "row sp" }, c.id ? h("button", { class: "btn red sm", onclick: async () => { if (!confirm("Delete this class from the schedule? Members' replies stay in Zoho.")) return; await api("", { action: "deleteClass", id: c.id }); dlg.close(); toast("Deleted"); showSchedule(); } }, "Delete") : h("span"),
        h("div", { class: "row" }, h("button", { class: "btn soft", onclick: () => dlg.close() }, "Cancel"),
          h("button", { class: "btn", onclick: async () => {
            const cls = { id: c.id, club: clubId, clubName: clubName(clubId), cancelled: cancelled.checked };
            for (const k of Object.keys(f)) cls[k] = f[k].value.trim();
            try { const x = await api("", { action: "saveClass", cls }); if (!x.ok) throw new Error(x.error || "Not saved"); dlg.close(); toast("Saved ✓ Members see it within a minute"); showSchedule(); } catch (e) { toast(e.message); }
          } }, "Save")))));
    dlg.addEventListener("close", () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  }

  // ---------- Members & links ----------
  let MEM = null, memFilter = { q: "", club: "", status: "active" };
  async function showMembers() {
    MEM = MEM || (await api("?view=members")).members;
    const base = location.origin + "/#m=";
    const msg = m => `Hi ${m.first || m.name.split(" ")[0]}! 🌸 Here is your own Zealver Clubs app: ${base}${m.code}\n\nTap the link, then choose "Add to Home Screen" to keep it on your phone. Please don't share this link — it's just for you.`;
    const list = MEM.filter(m => (!memFilter.club || m.club === memFilter.club) && (!memFilter.status || m.status === memFilter.status)
      && (!memFilter.q || (m.name + " " + m.phone).toLowerCase().includes(memFilter.q.toLowerCase()))).sort((a, b) => a.name.localeCompare(b.name));
    const ensure = async m => { if (!m.code) { const r = await api("", { action: "memberLink", id: m.id }); m.code = r.code; } return m; };
    const clubsSeen = [...new Set(MEM.map(m => m.club).filter(Boolean))].sort();
    view().replaceChildren(
      h("div", { class: "row sp" }, h("h1", { text: "Members & app links" }), h("button", { class: "btn soft sm", onclick: () => { MEM = null; showMembers(); } }, "Refresh from Zoho")),
      h("div", { class: "row" },
        h("input", { type: "search", placeholder: "Search name or phone", value: memFilter.q, oninput: e => { memFilter.q = e.target.value; showMembers(); } }),
        h("select", { onchange: e => { memFilter.club = e.target.value; showMembers(); } }, h("option", { value: "" }, "All clubs"), clubsSeen.map(c => h("option", { value: c, selected: memFilter.club === c ? true : null }, c))),
        h("select", { onchange: e => { memFilter.status = e.target.value; showMembers(); } }, [["active", "Active"], ["trial", "Trial"], ["expired", "Expired"], ["", "Everyone"]].map(([v, l]) => h("option", { value: v, selected: memFilter.status === v ? true : null }, l))),
        h("span", { class: "muted", text: `${list.length} shown` })),
      h("div", { class: "card", style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, ["Member", "Club", "Status", "Renews", "Sessions left", "Last opened app", "App link"].map(t => h("th", { text: t })))),
        h("tbody", {}, list.map(m => h("tr", {},
          h("td", {}, h("strong", { text: m.name }), h("div", { class: "muted", text: m.phone })),
          h("td", { text: m.club }),
          h("td", {}, h("span", { class: "chip " + (m.status === "active" ? "green" : m.status === "trial" ? "orange" : "red"), text: m.status === "trial" ? `Trial ${fmt(m.trial)}` : m.status })),
          h("td", { text: fmt(m.renews, { day: "numeric", month: "short", year: "numeric" }) }), h("td", { text: String(m.sessionsLeft) }),
          h("td", { text: m.lastSeen ? fmt(m.lastSeen.slice(0, 10)) : "Not yet" }),
          h("td", {}, h("div", { class: "row" },
            h("button", { class: "btn sm", onclick: async () => { await ensure(m); await navigator.clipboard.writeText(msg(m)); toast(`WhatsApp message for ${m.first || m.name} copied. Paste it in her chat.`); showMembers(); } }, "Copy WhatsApp message"),
            m.code ? h("button", { class: "btn soft sm", onclick: async () => { if (!confirm(`Make a new link for ${m.name}? Her old link stops working.`)) return; const r = await api("", { action: "memberLink", id: m.id }); m.code = r.code; toast("New link made"); showMembers(); } }, "New link") : null,
            h("button", { class: "btn soft sm", onclick: async () => { const d = prompt(`Trial class date for ${m.name} (YYYY-MM-DD). Leave empty to remove.`, m.trial || today); if (d === null) return; await api("", { action: "setTrial", id: m.id, date: d.trim() || null }); m.trial = d.trim(); toast("Saved"); } }, "Trial date")))))))));
  }

  // ---------- News ----------
  async function showNews() {
    const r = await api("?view=news");
    view().replaceChildren(h("div", { class: "row sp" }, h("h1", { text: "Club news" }), h("button", { class: "btn", onclick: () => newsForm({}) }, "＋ Post news")),
      r.news.length ? h("div", { class: "grid" }, r.news.map(n => h("div", { class: "card" },
        h("div", { class: "row sp" }, h("strong", { text: `${n.Emoji || "📣"} ${n.Name}` }), h("span", { class: "chip " + (!n.Show_Until || n.Show_Until >= today ? "green" : ""), text: !n.Show_Until || n.Show_Until >= today ? "Showing" : "Ended" })),
        n.Message ? h("p", { style: "white-space:pre-line;margin:0", text: n.Message }) : null,
        h("div", { class: "muted", text: `${(n.Clubs || []).join(", ")} · from ${fmt(n.Show_From)}${n.Show_Until ? " until " + fmt(n.Show_Until) : ""}` }),
        h("div", { class: "row" }, h("button", { class: "btn soft sm", onclick: () => newsForm(n) }, "Edit"),
          h("button", { class: "btn red sm", onclick: async () => { if (!confirm("Delete this news?")) return; await api("", { action: "deleteNews", id: n.id }); toast("Deleted"); showNews(); } }, "Delete")))))
        : h("div", { class: "card" }, h("p", { text: "No news yet. Post the first one — members see it on their Home screen." })));
  }
  function newsForm(n) {
    const title = h("input", { value: n.Name || "" }), msg = h("textarea", { rows: 4 }, n.Message || ""), emoji = h("input", { value: n.Emoji || "📣", style: "width:80px" });
    const from = h("input", { type: "date", value: n.Show_From || today }), until = h("input", { type: "date", value: n.Show_Until || "" });
    const picks = CLUB_TAGS.map(c => { const b = h("input", { type: "checkbox", checked: (n.Clubs || ["All clubs"]).includes(c) ? true : null }); return [c, b]; });
    const dlg = h("dialog", {}, h("div", { class: "in" }, h("h2", { text: n.id ? "Edit news" : "Post news" }),
      h("div", { class: "form" }, h("label", { class: "field wide" }, h("span", { text: "Title" }), title), h("label", { class: "field wide" }, h("span", { text: "Message" }), msg),
        h("label", { class: "field" }, h("span", { text: "Emoji" }), emoji), h("label", { class: "field" }, h("span", { text: "Show from" }), from), h("label", { class: "field" }, h("span", { text: "Show until (optional)" }), until),
        h("div", { class: "field wide" }, h("span", { text: "Who sees it" }), h("div", { class: "row" }, picks.map(([c, b]) => h("label", { class: "row" }, b, c === "SoBo" ? "South Mumbai" : c))))),
      h("div", { class: "row" }, h("button", { class: "btn soft", onclick: () => dlg.close() }, "Cancel"),
        h("button", { class: "btn", onclick: async () => {
          try { const x = await api("", { action: "saveNews", news: { id: n.id, title: title.value.trim(), message: msg.value.trim(), emoji: emoji.value.trim(), from: from.value, until: until.value, clubs: picks.filter(([, b]) => b.checked).map(([c]) => c) } });
            if (!x.ok) throw new Error(x.error || "Not saved"); dlg.close(); toast("Posted ✓"); showNews(); } catch (e) { toast(e.message); } } }, "Save"))));
    dlg.addEventListener("close", () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  }

  // ---------- Inbox ----------
  let inboxType = "";
  async function showInbox() {
    const r = await api("?view=inbox");
    badge.inbox = r.feedback.filter(f => f.Feedback_Status === "New").length;
    const types = [...new Set(r.feedback.map(f => f.Feedback_Type).filter(Boolean))];
    const list = r.feedback.filter(f => !inboxType || f.Feedback_Type === inboxType);
    const ratings = r.feedback.filter(f => f.Feedback_Type === "Class rating" && f.Rating);
    const avg = ratings.length ? (ratings.reduce((s, f) => s + f.Rating, 0) / ratings.length).toFixed(1) : "–";
    const setStatus = async (f, status) => { await api("", { action: "feedbackStatus", id: f.id, status }); f.Feedback_Status = status; showInbox(); };
    view().replaceChildren(h("h1", { text: "Inbox" }),
      h("div", { class: "grid" }, h("div", { class: "card" }, h("span", { class: "muted", text: "Average class rating" }), h("span", { class: "big", text: `${avg} ⭐` }), h("span", { class: "muted", text: `${ratings.length} ratings` })),
        h("div", { class: "card" }, h("span", { class: "muted", text: "New" }), h("span", { class: "big", text: String(badge.inbox) }))),
      h("div", { class: "row" }, h("button", { class: "btn sm " + (inboxType ? "soft" : ""), onclick: () => { inboxType = ""; showInbox(); } }, "All"),
        types.map(t => h("button", { class: "btn sm " + (inboxType === t ? "" : "soft"), onclick: () => { inboxType = t; showInbox(); } }, t))),
      list.length ? h("div", { class: "grid" }, list.map(f => h("div", { class: "card" },
        h("div", { class: "row sp" }, h("strong", { text: f.Feedback_Type || "Feedback" }), h("span", { class: "chip " + (f.Feedback_Status === "New" ? "orange" : f.Feedback_Status === "Done" ? "green" : ""), text: f.Feedback_Status || "New" })),
        h("div", { class: "muted", text: `${f.Member?.name || ""} · ${fmt((f.Created_Time || "").slice(0, 10))}${f.Class_Date ? " · class " + fmt(f.Class_Date) : ""}` }),
        f.Rating ? h("div", { text: "⭐".repeat(f.Rating) }) : null, f.Message ? h("p", { style: "white-space:pre-line;margin:0", text: f.Message }) : null,
        f.Feedback_Type === "Story" ? h("span", { class: "chip " + (f.OK_to_Share === "Yes" ? "green" : ""), text: f.OK_to_Share === "Yes" ? "OK to share with first name" : "Keep private / ask first" }) : null,
        f.Details ? h("details", {}, h("summary", { class: "muted", text: "More answers" }), h("pre", { style: "white-space:pre-wrap;font-size:13px;margin:0", text: f.Details })) : null,
        h("div", { class: "row" }, f.Feedback_Status !== "Seen" ? h("button", { class: "btn soft sm", onclick: () => setStatus(f, "Seen") }, "Mark seen") : null,
          f.Feedback_Status !== "Done" ? h("button", { class: "btn soft sm", onclick: () => setStatus(f, "Done") }, "Done") : null))))
        : h("div", { class: "card" }, h("p", { text: "Nothing here yet." })),
      h("h2", { text: "Referrals" }),
      r.referrals.length ? h("div", { class: "card", style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, ["Friend", "Phone", "Referred by", "Lead status", "When"].map(t => h("th", { text: t })))),
        h("tbody", {}, r.referrals.map(l => h("tr", {}, h("td", { text: [l.First_Name, l.Last_Name].filter(Boolean).join(" ") }), h("td", { text: l.Mobile || "" }),
          h("td", { text: l.Referred_By_Member?.name || "" }), h("td", { text: l.Lead_Status || "New" }), h("td", { text: fmt((l.Created_Time || "").slice(0, 10)) }))))),
        h("p", { class: "muted", text: "Referrals are Leads in Zoho. Follow up there as usual." }))
        : h("div", { class: "card" }, h("p", { text: "No referrals yet." })));
  }

  // ---------- Challenges ----------
  async function showChallenges() {
    const r = await api("?view=challenges");
    const groups = {}; for (const e of r.entries) (groups[e.Challenge || e.Challenge_ID] ||= []).push(e);
    view().replaceChildren(h("h1", { text: "Challenges" }),
      Object.keys(groups).length ? h("div", { class: "grid" }, Object.entries(groups).map(([name, rows]) => h("div", { class: "card" },
        h("div", { class: "row sp" }, h("strong", { text: name }), h("span", { class: "chip green", text: `${rows.filter(x => x.Entry_Status === "Finished").length} finished` })),
        h("table", {}, h("tbody", {}, rows.sort((a, b) => (b.Progress || 0) - (a.Progress || 0)).map(x => h("tr", {}, h("td", { text: x.Member?.name || "" }),
          h("td", { text: `${x.Progress ?? 0}${x.Goal ? " / " + x.Goal : ""}` }), h("td", {}, h("span", { class: "chip " + (x.Entry_Status === "Finished" ? "green" : x.Entry_Status === "Left" ? "red" : ""), text: x.Entry_Status || "" })))))))))
        : h("div", { class: "card" }, h("p", { text: "No one has joined a challenge yet." })));
  }

  // ---------- Photos ----------
  async function showPhotos() {
    const r = await api("?view=photos");
    const link = h("input", { type: "url", placeholder: "Google Drive or image link" }), cap = h("input", { placeholder: "Caption, e.g. Thursday dance" }), date = h("input", { type: "date", value: today });
    const picks = CLUB_TAGS.map(c => { const b = h("input", { type: "checkbox", checked: c === "All clubs" ? true : null }); return [c, b]; });
    view().replaceChildren(h("h1", { text: "Class photos" }),
      h("div", { class: "card" }, h("strong", { text: "Add a photo" }),
        h("p", { class: "muted", text: "Put the photo in Google Drive, set sharing to “Anyone with the link”, and paste the link here." }),
        h("div", { class: "form" }, h("label", { class: "field wide" }, h("span", { text: "Photo link" }), link), h("label", { class: "field" }, h("span", { text: "Caption" }), cap), h("label", { class: "field" }, h("span", { text: "Date" }), date),
          h("div", { class: "field wide" }, h("span", { text: "Which club" }), h("div", { class: "row" }, picks.map(([c, b]) => h("label", { class: "row" }, b, c === "SoBo" ? "South Mumbai" : c))))),
        h("button", { class: "btn", onclick: async () => { try { const x = await api("", { action: "savePhoto", photo: { link: link.value.trim(), caption: cap.value.trim(), date: date.value, clubs: picks.filter(([, b]) => b.checked).map(([c]) => c) } }); if (!x.ok) throw new Error(x.error); toast("Added ✓"); showPhotos(); } catch (e) { toast(e.message); } } }, "Add photo")),
      h("div", { class: "grid" }, r.photos.map(p => h("div", { class: "card" }, h("img", { src: (p.Photo_Link.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/) ? `https://drive.google.com/thumbnail?id=${RegExp.$1}&sz=w600` : p.Photo_Link), alt: p.Caption || "", style: "width:100%;border-radius:12px;aspect-ratio:4/3;object-fit:cover;background:#eee" }),
        h("strong", { text: p.Caption || p.Name }), h("div", { class: "muted", text: `${(p.Clubs || []).join(", ")} · ${fmt(p.Photo_Date)}` }),
        h("button", { class: "btn red sm", onclick: async () => { if (!confirm("Remove this photo from the app?")) return; await api("", { action: "deletePhoto", id: p.id }); showPhotos(); } }, "Remove")))));
  }

  (async () => { if (A.ticket) { try { await loadClubs(); } catch {} } render(); })();
})();
