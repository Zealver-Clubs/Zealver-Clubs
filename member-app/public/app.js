// Zealver Clubs member app (beta). Screens from the 29 Nov 2026 prototype; members and saved data come from Zoho via /api.
(() => {
  const LOGO = window.ZLOGO, DATA = window.ZDATA;
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "html") n.innerHTML = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
    return n;
  };

  // ---------- dates ----------
  const DAY = 864e5;
  const iso = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  // The app always uses the real date. DEMO (beta only) keeps the class rating open for the member's most recent class,
  // so the rating can be seen any day. Set DEMO to false for the real launch: then rating is open for 24 hours after class.
  const DEMO = true;
  let TODAY = iso(Date.now());
  const fmt = (d, o) => new Date(typeof d === "string" ? d + "T12:00:00" : d).toLocaleDateString("en-IN", o || { weekday: "long", day: "numeric", month: "long" });
  const sday = d => fmt(d, { weekday: "short", day: "numeric", month: "short" });
  const greet = () => { const hr = new Date().getHours(); return hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening"; };
  const tueThu = (from, n, back) => { const out = []; let t = new Date(from + "T12:00:00").getTime(); const step = back ? -DAY : DAY; let guard = 0; while (out.length < n && guard++ < 400) { const d = new Date(t); if (d.getDay() === 2 || d.getDay() === 4) out.push(iso(d)); t += step; } return back ? out.reverse() : out; };

  // ---------- clubs (from zealverclubs.com) ----------
  const ZOOM = Object.fromEntries(DATA.zoom.slice(0, 16).map(z => [z.d, z]));
  const CLUBS = {
    andheri: { name: "Andheri West", mode: "in-person", days: "Tuesdays and Thursdays", time: "11:00 AM to 1:00 PM", start: "11:00 AM",
      venue: "Yoga Room, The Classique Club", address: "Inside The Classique Club, behind Infiniti Mall, Phase D, Shastri Nagar, Andheri West, Mumbai",
      map: "https://www.google.com/maps/search/?api=1&query=The%20Classique%20Club%2C%20Shastri%20Nagar%2C%20Andheri%20West%2C%20Mumbai",
      upcoming: () => tueThu(TODAY, 6), past: () => tueThu(iso(Date.parse(TODAY + "T12:00:00") - DAY), 12, true) },
    south: { name: "South Mumbai", mode: "in-person", days: "Event days (Mondays and Wednesdays)", time: "5:00 to 6:00 PM", start: "5:00 PM",
      venue: "Assembly Hall, Sundatta High School, Tardeo", address: "Sundatta High School, Tardeo, South Mumbai", map: "https://maps.app.goo.gl/bhjnQYKkRAMPAfrLA",
      events: { "2026-11-16": "Kishore Kumar hits", "2026-11-18": "1960s Bollywood hits", "2026-11-23": "1970s Bollywood hits", "2026-12-09": "1980s Bollywood hits", "2026-12-14": "1990s Bollywood hits", "2026-12-16": "2000s Bollywood hits" },
      upcoming() { return Object.keys(this.events).filter(d => d >= TODAY).slice(0, 6); }, past() { return ["2026-10-12", "2026-10-14", "2026-10-19", ...Object.keys(this.events)].filter(d => d < TODAY).sort(); } },
    online: { name: "India Online Batch", mode: "online", days: "Tuesdays and Thursdays", time: "4:00 to 5:00 PM (IST)", start: "4:00 PM",
      venue: "Live on Zoom, from home", upcoming: () => tueThu(TODAY, 6), past: () => tueThu(iso(Date.parse(TODAY + "T12:00:00") - DAY), 12, true) },
  };

  // ---------- member directory ----------
  // Members come from Zoho (the source of truth) through the app's server (/api). ME is the signed-in member.
  let ME = null, CREWS = {}, BOOTING = true;
  // What the Zealver team enters in the admin view (Zoho): this club's classes, news and photos.
  let SCHEDULE = [], NEWS = [], PHOTOS = [], PAYMENTS = [];
  // Payments: "Pay by UPI" (or the team's link), then "I've paid" — her membership starts straight away and the team checks
  // the money arrived. "Paid ✓" shows for a week. No Razorpay needed.
  let UPI = null;
  const rupees = n => "₹" + Number(n || 0).toLocaleString("en-IN");
  const upiHref = p => `upi://pay?pa=${encodeURIComponent(UPI.id)}&pn=${encodeURIComponent(UPI.name)}&am=${p.amount}&cu=INR&tn=${encodeURIComponent(("Zealver " + first() + " " + p.plan).slice(0, 60))}`;
  const pending = () => PAYMENTS.filter(p => p.status === "Pending");
  function payCards() {
    return PAYMENTS.map(p => p.status === "Pending"
      ? h("div", { class: "card orange", style: "margin-top:14px" },
          h("strong", { style: "font-size:19px", text: `💳 Payment due: ${rupees(p.amount)}` }),
          h("p", { style: "font-size:17px", text: `${p.plan}${p.start ? " · from " + fmt(p.start, { day: "numeric", month: "long" }) : ""}` }),
          p.link ? h("a", { class: "btn full", href: p.link, target: "_blank", rel: "noopener" }, "Pay now") : null,
          UPI ? h("a", { class: "btn full" + (p.link ? " line" : ""), style: "margin-top:8px", href: upiHref(p) }, `Pay ${rupees(p.amount)} by UPI`) : null,
          UPI ? h("p", { class: "note", text: `Or pay to UPI ID ${UPI.id} (${UPI.name}) from any UPI app.` }) : null,
          !p.link && !UPI ? h("p", { style: "font-size:17px", text: "Pay the Zealver team by UPI, bank transfer or cash, the usual way." }) : null,
          h("button", { class: "btn green full", style: "margin-top:8px", onclick: () => openSheet("paid", p) }, "✅ I've paid"),
          h("p", { class: "note", text: "Once you've paid, tap “I've paid”. Your membership starts straight away." }))
      : h("div", { class: "card green", style: "margin-top:14px" },
          h("strong", { style: "font-size:19px", text: `✅ Paid ${rupees(p.amount)}. Thank you!` }),
          h("p", { style: "font-size:17px", text: `${p.plan}${p.start ? " · from " + fmt(p.start, { day: "numeric", month: "long" }) : ""}` }),
          p.toCheck ? h("p", { class: "note", text: "Your membership has started. The Zealver team will confirm your payment." }) : null));
  }
  // "Renew" / "Choose your plan" when there's nothing to pay yet.
  const renewButton = (label = "Renew my membership") => h("button", { class: "btn full", onclick: () => openSheet("plans") }, label);
  async function refreshMe() { const r = await api("me").catch(() => null); if (r && r.ok) useMember(r); render(); }
  function paidPanel(p) {
    const note = h("input", { type: "text", autocomplete: "off", placeholder: "e.g. UPI reference, or “cash to Priya”" });
    const err = h("p", { class: "err", role: "alert" });
    const btn = h("button", { class: "btn full", onclick: async () => {
      btn.disabled = true; err.textContent = "Saving…";
      const r = await api("pay", { action: "paid", id: p.id, note: note.value }).catch(() => ({ ok: false }));
      if (!r.ok) { btn.disabled = false; err.textContent = r.error && r.error !== "server" ? r.error : "Couldn't save. Please check your internet and try again."; return; }
      sheetK = null; await refreshMe(); toast("Thank you! Your membership has started 🎉");
    } }, "Yes, I've paid");
    return [h("h2", { class: "h", text: `Have you paid ${rupees(p.amount)}?` }),
      h("p", { style: "font-size:18px", text: `For ${p.plan}. Your membership starts straight away, and the Zealver team will check the payment.` }),
      h("label", { class: "field" }, h("span", { text: "Payment reference (optional)" }), note), btn, err,
      h("button", { class: "btn line full", onclick: closeSheet }, "Not yet")];
  }
  const CYCLE = { Monthly: "Monthly", Quarterly: "3 months", "Class Pass": "Class Pass · use within 3 months", Once: "One event" };
  function plansPanel() {
    const box = h("div", {}, h("p", { class: "sub", text: "Loading plans…" }));
    api("pay").then(r => {
      if (!r.ok || !r.plans?.length) { box.replaceChildren(h("p", { style: "font-size:18px", text: r.ok ? "There are no plans to choose right now. Please ask the Zealver team." : "Couldn't load the plans. Please try again." })); return; }
      if ("upi" in r) UPI = r.upi;
      const multi = r.plans.every(p => p.cycle === "Once"), sel = new Set();
      const total = h("p", { style: "font-size:19px;font-weight:700;margin:10px 0" }), err = h("p", { class: "err", role: "alert" });
      const go = h("button", { class: "btn full", disabled: true }, "Continue to payment");
      const upd = () => {
        const ch = r.plans.filter(p => sel.has(p.id)); go.disabled = !ch.length;
        if (!ch.length) { total.textContent = ""; return; }
        if (ch.length > 1) { const base = ch.reduce((a, p) => a + p.fullAmount, 0), pct = ([...r.tiers].reverse().find(t => ch.length >= t.n) || { pct: 0 }).pct;
          total.textContent = `Total ${rupees(Math.round(base * (1 - pct / 100)))}${pct ? ` (${pct}% off for ${ch.length} events)` : ""}`; }
        else total.textContent = `Total ${rupees(ch[0].price)}`;
      };
      const rows = r.plans.map(p => { const inp = h("input", { type: multi ? "checkbox" : "radio", name: "plan", style: "width:26px;height:26px;flex:none" });
        inp.addEventListener("change", () => { if (!multi) sel.clear(); inp.checked ? sel.add(p.id) : sel.delete(p.id); upd(); });
        return h("label", { class: "card", style: "display:flex;gap:12px;align-items:center;margin-top:10px;cursor:pointer" }, inp,
          h("div", { style: "flex:1" }, h("strong", { style: "font-size:18px", text: p.cycle === "Once" ? p.name : CYCLE[p.cycle] || p.cycle }),
            h("div", { class: "note", text: p.cycle === "Once" ? "South Mumbai event" : `${p.name} · ${p.sessions} classes` })),
          h("div", { style: "text-align:right" }, p.price < p.fullAmount ? h("div", { class: "note", style: "text-decoration:line-through", text: rupees(p.fullAmount) }) : null,
            h("strong", { style: "font-size:18px", text: rupees(p.price) }))); });
      go.addEventListener("click", async () => {
        go.disabled = true; err.textContent = "Getting your payment ready…";
        const x = await api("pay", { action: "request", planIds: [...sel] }).catch(() => ({ ok: false }));
        if (!x.ok) { go.disabled = false; err.textContent = x.error && x.error !== "server" ? x.error : "Couldn't do that. Please try again."; return; }
        sheetK = null; await refreshMe(); toast("Your payment is ready below 👇");
      });
      box.replaceChildren(...(multi ? [h("p", { class: "note", text: `Book 2 or more events together and save: ${r.tiers.filter(t => t.pct).map(t => `${t.n}+ events ${t.pct}% off`).join(", ")}.` })] : []), ...rows, total, go, err);
    });
    return [h("h2", { class: "h", text: me().club === "south" ? "Book your events" : "Choose your plan" }), box];
  }
  function welcomePay() {
    return h("div", { class: "hero" },
      h("span", { class: "logo-wrap" }, h("img", { class: "logo", style: "height:50px", src: LOGO, alt: "Zealver Clubs" })),
      h("div", { style: "font-size:56px", text: "🌸" }),
      h("h1", { class: "h", text: `Welcome to Zealver, ${first()}!` }),
      h("p", { class: "sub", style: "font-size:19px", text: "One last step: pay for your membership. Your app opens as soon as you tap “I've paid”." }),
      pending().length ? h("div", { style: "text-align:left;width:100%" }, ...payCards()) : renewButton("Choose your plan"),
      h("a", { class: "btn line full", href: "tel:+919152158933" }, "📞 Call +91 91521 58933"));
  }
  const classOn = d => SCHEDULE.find(c => c.date === d && !c.cancelled);
  const ytId = u => (String(u || "").match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/) || [])[1];
  function applySchedule() {
    if (!ME || !SCHEDULE.length) return;
    const c = CLUBS[ME.club], live = SCHEDULE.filter(x => !x.cancelled).map(x => x.date).sort();
    c.upcoming = () => live.filter(d => d >= TODAY).slice(0, 6);
    c.past = () => live.filter(d => d < TODAY);
  }
  const ZEALVER_WA = "919152158933";
  const isTrial = () => me()?.status === "trial";
  const joinLink = () => `https://wa.me/${ZEALVER_WA}?text=${encodeURIComponent(`Hi Zealver, I enjoyed my trial class at ${club().name} and would like to join. – ${first()}`)}`;
  const inviteLink = () => `https://wa.me/?text=${encodeURIComponent(`Hi! I go to Zealver Clubs: fun, fitness and friendship for women 60+. Seated dance, health talks and lovely new friends 💃\n\nYour first class is free! WhatsApp Zealver here: https://wa.me/${ZEALVER_WA}\nor call +91 91521 58933 · zealverclubs.com\n\nTell them ${first()} sent you 🌸`)}`;

  // News: real items from zealverclubs.com and today's date; "sample" ones are dummy until the team adds real news.
  const ANNOUNCEMENTS = [
    { id: "a2", date: "2026-11-14", e: "💙", t: "Today is World Diabetes Day", b: "Watch \"Same thali. Smaller sugar spike.\" in Learn. Protein and vegetables first, rice or roti last.", clubs: ["all"] },
    { id: "a3", date: "2026-11-12", e: "🎤", t: "Kishore Kumar evening, Mon 16 Nov", b: "South Mumbai: Kishore Kumar hits at Sundatta High School, Tardeo, 5 to 6 PM. Then 1960s hits on Wed 18 Nov.", clubs: ["south", "all-news"] },
    { id: "a4", date: "2026-11-10", e: "🎂", t: "November birthday lunch", b: "We'll celebrate this month's birthdays together after class on Thursday 26 November. Bring your smile!", clubs: ["andheri"], sample: true },
    { id: "a5", date: "2026-11-10", e: "📹", t: "Zoom links are now in the app", b: "No more searching WhatsApp: tap Join on Zoom on the Home screen, 15 minutes before class.", clubs: ["online"] },
    { id: "a1", date: "2026-11-14", e: "🎉", t: "Welcome to your Zealver app", b: "Your classes, videos and club news, all in one place.", clubs: ["all"] },
  ];
  // Andheri class plan: the real October plan is on the website; November/December themes below are SAMPLE until the team sends the real plan.
  const ANDHERI_PLAN = [
    { talk: "Sleep and recovery", dance: "Golden-era Bollywood", activity: "Memory games" },
    { talk: "Strong bones after 60", dance: "Kishore Kumar hits", activity: "Antakshari" },
    { talk: "Steady blood sugar", dance: "Seated bhangra", activity: "Healthy recipe swap" },
    { talk: "Preventing falls", dance: "70s retro", activity: "Balance challenge" },
    { talk: "Friendship and belonging", dance: "Garba lite", activity: "Birthday lunch celebration" },
    { talk: "Heart health", dance: "80s retro" },
  ];
  const ONLINE_PLAN = [
    { talk: "Protein at every meal", dance: "Chair dance warm-up" }, { talk: "Vitamin D and bones", dance: "Retro Bollywood" },
    { talk: "Better sleep", dance: "Seated garba" }, { talk: "Knee pain: move or rest?", dance: "Chair strength set" },
    { talk: "Healthy snacks", dance: "Kishore Kumar hits" }, { talk: "Staying sharp", dance: "Memory dance" },
  ];
  const ACTIVITIES = [["class", "💃", "Came to Zealver class"], ["walk", "🚶‍♀️", "Went for a walk"], ["practice", "🎵", "Practised a video"], ["stretch", "🧘‍♀️", "Stretching / yoga"], ["strength", "💪", "Strength exercises"], ["other", "✨", "Something else active"]];
  const ACT = Object.fromEntries(ACTIVITIES.map(a => [a[0], a]));
  const CATS = [["all", "Videos"], ["insta", "Instagram"], ["guides", "Guides"], ["recipes", "Recipes"], ["music", "Class music"]];
  const VCATS = [["all", "All"], ["Nutrition - batch 1", "Healthy eating"], ["Nutrition - blood sugar & metabolism", "Blood sugar"], ["Nutrition - inflammation, gut & vitamins", "Gut & vitamins"], ["Recipes", "Recipes"]];
  const GUIDE_ICON = g => ({ fall: "🦶", blood: "🩸", sugar: "🩸", diab: "🩸", inflam: "🥗", meno: "🌸", stress: "🌿", arthr: "🦴", knee: "🦵", press: "❤️", chol: "❤️", vitamin: "☀️", dement: "🧠", friend: "👭", lonel: "👭", acid: "🍵", bladder: "💧", urine: "💧", grief: "🕊️", mood: "💛", cancer: "🎗️", eye: "👓", hear: "👂", indep: "🏠", joint: "🦴", neck: "🧍‍♀️", posture: "🧍‍♀️", oral: "🦷", question: "🩺", recover: "🌱", travel: "✈️", walk: "🚶‍♀️", yoga: "🧘‍♀️", xray: "🩻", first: "👋" }[Object.keys({ fall: 1, blood: 1, sugar: 1, diab: 1, inflam: 1, meno: 1, stress: 1, arthr: 1, knee: 1, press: 1, chol: 1, vitamin: 1, dement: 1, friend: 1, lonel: 1, acid: 1, bladder: 1, urine: 1, grief: 1, mood: 1, cancer: 1, eye: 1, hear: 1, indep: 1, joint: 1, neck: 1, posture: 1, oral: 1, question: 1, recover: 1, travel: 1, walk: 1, yoga: 1, xray: 1, first: 1 }).find(k => g.slug.includes(k))] || "📘");
  // SAMPLE class playlist: song names only, until instructors share the real weekly playlist.
  const PLAYLIST = [["Warm-up", "Yeh Dosti (Sholay)", "Kishore Kumar, Manna Dey"], ["Warm-up", "Pal Pal Dil Ke Paas", "Kishore Kumar"], ["Main dance", "Mehbooba Mehbooba", "R. D. Burman"], ["Main dance", "Dum Maro Dum", "Asha Bhosle"], ["Main dance", "Dancing Queen", "ABBA"], ["Cool-down", "Lag Jaa Gale", "Lata Mangeshkar"]];
  // Live YouTube: these lists always show the newest uploads, with no app update needed.
  const YT_CHANNEL = "Mgz1J6dWE-ysiubyZTyvoA"; // UCMgz1J6dWE-ysiubyZTyvoA
  const YT_LIVE = { all: "UU" + YT_CHANNEL, shorts: "UUSH" + YT_CHANNEL, long: "UULF" + YT_CHANNEL, dance: "PLWVqm8ggjPZ4", podcast: "PLHjDoesrYG_4" };
  // Instagram: paste a feed address here once the account is connected (e.g. a free Behold.so JSON feed) and the newest posts load by themselves.
  const INSTAGRAM_FEED_URL = "";
  const FOLLOW = [
    ["📸", "Instagram", "Photos and reels from every club", "https://www.instagram.com/zealverclubs"],
    ["▶️", "YouTube", "Health shorts, dance videos and the podcast", "https://www.youtube.com/@ZealverClubs"],
    ["📘", "Facebook", "News and photos from Zealver Clubs", "https://www.facebook.com/p/Zealver-Clubs-61586015622824/"],
    ["🌐", "Website", "Knowledge Hub, events and news", "https://www.zealverclubs.com"],
  ];

  // ---------- state (saved on this phone) ----------
  const KEY = "zealver-member-app-v5";
  const fresh = () => ({ phone: null, tab: "home", libCat: "all", log: {}, attended: [], read: [], watched: [],
    steps: {}, goal: 5000, ch: {}, sent: 0, moved: [], going: [], stepSrc: null, checkins: [] });
  let S; try { S = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || "null") || {}); } catch (e) { S = fresh(); }
  // A personal link (…#m=CODE) sets the phone up for that member straight away.
  let LINK_CODE = null;
  try { const m = (location.hash.match(/[#&]m=([A-Za-z0-9]+)/) || [])[1]; if (m) { LINK_CODE = m; history.replaceState(null, "", location.pathname + location.search); } } catch (e) {}
  // A different personal link opened in the same tab (only the #m=… part changes, so the page doesn't reload by itself).
  window.addEventListener("hashchange", () => { if (/[#&]m=/.test(location.hash)) location.reload(); });
  let sheetK = null, sheetArg = null;
  const applyDemoDay = () => {};
  applyDemoDay();
  const resolveTrials = () => {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} scheduleSync(); };
  const me = () => ME;

  // ---------- talking to the app's server (which talks to Zoho) ----------
  const SYNC_KEYS = ["log", "attended", "read", "watched", "steps", "goal", "ch", "sent", "moved", "going", "stepSrc", "checkins"];
  async function api(path, body) {
    const r = await fetch("/api/" + path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: "Bearer " + S.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let d = {}; try { d = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, ...d };
  }
  const payload = () => {
    const d = {}; SYNC_KEYS.forEach(k => { d[k] = S[k]; });
    // Keep the saved record small: the last 150 days of steps and activities.
    const cut = iso(Date.now() - 150 * DAY);
    d.steps = Object.fromEntries(Object.entries(S.steps || {}).filter(([k]) => k >= cut));
    d.log = Object.fromEntries(Object.entries(S.log || {}).filter(([k]) => k >= cut));
    // What other members may see in challenges: progress only, nothing else.
    const pub = { ch: Object.fromEntries(Object.keys(S.ch || {}).map(id => { const c = CHALLENGES.find(x => x.id === id); return [id, c ? progress(c) : 0]; })) };
    return { d, pub };
  };
  let syncTimer = null;
  function scheduleSync() {
    if (!ME || BOOTING) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      let p; try { p = JSON.stringify(payload()); } catch (e) { return; }
      if (p === S.lastSynced) return;
      const r = await api("save", { data: JSON.parse(p) }).catch(() => ({ ok: false }));
      if (r.ok) { S.lastSynced = p; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
    }, 1500);
  }
  function useMember(r) {
    const m = r.member;
    if (S.memberId && S.memberId !== m.id) { const token = S.token; S = fresh(); S.token = token; }
    S.memberId = m.id; ME = m; CREWS = r.crews || CREWS; if ("upi" in r) UPI = r.upi;
    SCHEDULE = m.schedule || []; NEWS = m.news || []; PHOTOS = m.photos || []; PAYMENTS = m.payments || []; applySchedule();
    if (m.events && Object.keys(m.events).length) CLUBS.south.events = m.events;
    // Server copy wins unless this phone has changes it hasn't sent yet.
    const server = m.appData && m.appData.d;
    let localP = null; try { localP = JSON.stringify(payload()); } catch (e) {}
    const unsent = S.lastSynced && localP !== S.lastSynced;
    if (server && !unsent) { SYNC_KEYS.forEach(k => { if (server[k] !== undefined) S[k] = server[k]; }); try { S.lastSynced = JSON.stringify(payload()); } catch (e) {} }
    // Classes marked in Zealver's attendance register count as attended.
    S.attended = [...new Set([...(S.attended || []), ...(m.attendedDates || [])])].sort();
  }
  async function signIn(by) {
    const r = await api("login", by).catch(() => ({ ok: false, error: "offline" }));
    if (!r.ok) return r;
    S.token = r.ticket; S.tab = "home";
    useMember({ member: r.member, upi: r.upi });
    api("me").then(x => { if (x.ok) { CREWS = x.crews || {}; UPI = x.upi || null; render(); } }).catch(() => {});
    return r;
  }
  async function boot() {
    BOOTING = true; render();
    if (LINK_CODE) {
      const r = await signIn({ code: LINK_CODE });
      if (!r.ok && !S.token) { BOOTING = false; render(); toast(r.error === "not-found" ? "This link isn't working. Please ask the Zealver team for a new one." : "Couldn't connect. Please try again."); return; }
    } else if (S.token) {
      const r = await api("me").catch(() => ({ ok: false, status: 0 }));
      if (r.ok) useMember(r);
      else if (r.status === 401) { S.token = null; ME = null; }
      else toast("You're offline. Showing what's saved on this phone.");
    }
    BOOTING = false; render(); scheduleSync();
  }
  const club = () => CLUBS[me().club];
  const first = () => me().first || me().name.split(/[\s(]/)[0];
  const daysLeft = () => Math.round((Date.parse(me().end + "T12:00:00") - Date.parse(TODAY + "T12:00:00")) / DAY);
  const toast = t => { const p = $("#phone"); p.querySelector(".toast")?.remove(); const n = h("div", { class: "toast", role: "status", text: t }); p.append(n); setTimeout(() => n.remove(), 2200); };

  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>',
    act: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M9 15l2 2 4-4"/></svg>',
    lib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/></svg>',
    shop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
    me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    challenges: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 20h8M10 17h4"/></svg>',
  };

  // ---------- points, levels, challenges and badges (worked out from what the member has done) ----------
  const LEVELS = [["Spark", 0], ["Glow", 300], ["Shine", 800], ["Radiant", 1500], ["Zealver Star", 3000]];
  // Shorter strides for women 60+ (about 55 cm), so roughly 1,800 steps to a kilometre. Used only to count kilometres, never shown.
  const STEPS_PER_KM = 1800;
  const sumSteps = (from = "", to = "9999") => Object.entries(S.steps).reduce((a, [d, n]) => a + (d >= from && d <= to ? (+n || 0) : 0), 0);
  const addDays = (d, n) => iso(new Date(d + "T12:00:00").getTime() + n * DAY);
  // A class counts once its day has come and the member tapped "I'm coming".
  const classesCame = () => (S.going || []).filter(d => d <= TODAY);
  // Today's movement video. The Zealver team can set a video for a date here; other days rotate through the dance videos.
  const DAILY_VIDEO = {}; // e.g. "2026-12-01": { id: "uYOEBtFuu_0", t: "Badi Mushkil Hai: Seated Dance Fitness", s: "Moves every joint · follow along" }
  const todaysVideo = () => (ytId(classOn(TODAY)?.video) ? { id: ytId(classOn(TODAY).video), t: "Today's practice video", s: "Chosen by your Zealver team" } : null) || DAILY_VIDEO[TODAY] || DATA.dance[Math.floor(Date.parse(TODAY + "T12:00:00") / DAY) % DATA.dance.length];
  const CHALLENGES = [
    { id: "walk", e: "🚶‍♀️", t: "Getting started with walking", goal: 7, unit: "days", how: "The easiest one to begin with: a 10-minute walk each day.", slug: "walking-well-guide" },
    { id: "dance", e: "💃", t: "Dance every day", goal: 14, unit: "days", how: "Do today's practice video on the Home screen and tap Completed.", auto: "video" },
    { id: "steps", e: "👟", t: "5,000 steps a day", goal: 7, unit: "days", how: "Reach 5,000 steps on 7 days. Add your steps on the Home screen.", auto: "steps" },
    { id: "km100", e: "🏃‍♀️", t: "100 km challenge", goal: 100, unit: "km", days: 60, how: "Walk a total of 100 km in 60 days. Add your daily steps and watch the kilometres add up.", auto: "km" },
    { id: "balance", e: "🦶", t: "Steady on your feet", goal: 14, unit: "days", how: "10 minutes of chair-supported balance moves.", slug: "fall-prevention-guide" },
    { id: "plate", e: "🥗", t: "Colourful plate", goal: 21, unit: "days", how: "Add one extra vegetable or a handful of nuts to your day.", slug: "anti-inflammatory-diet-guide" },
  ];
  function progress(c) {
    const st = S.ch[c.id]; if (!st) return 0;
    if (c.auto === "video") return (S.moved || []).filter(d => d >= st.start).length;
    if (c.auto === "steps") return Object.entries(S.steps).filter(([d, n]) => d >= st.start && n >= 5000).length;
    if (c.auto === "km") return Math.floor(sumSteps(st.start, addDays(st.start, c.days - 1)) / STEPS_PER_KM * 10) / 10;
    return (st.days || []).length;
  }
  const finished = c => !!S.ch[c.id] && progress(c) >= c.goal;
  const manualDays = () => CHALLENGES.filter(c => !c.auto).reduce((a, c) => a + (S.ch[c.id]?.days || []).length, 0);
  const points = () => classesCame().length * 20 + (S.moved || []).length * 10 + manualDays() * 15 + CHALLENGES.filter(finished).length * 50
    + S.watched.length * 5 + Math.floor(sumSteps() / 1000) * 2 + (S.sent || 0) * 10 + (S.checkins || []).length * 20;
  function level(p = points()) { let i = 0; LEVELS.forEach((l, j) => { if (p >= l[1]) i = j; }); return { name: LEVELS[i][0], from: LEVELS[i][1], next: LEVELS[i + 1] }; }
  // Run a change, then say how many points it earned (and any new level).
  function earn(fn, msg) {
    const b = points(), lb = level(b).name; fn(); const a = points(), d = a - b, la = level(a).name;
    toast(la !== lb && d > 0 ? `🎉 You reached ${la}!` : d > 0 ? `${msg} · +${d} points ⭐` : msg);
  }
  const BADGES = () => [
    ["🌟", "First class", classesCame().length >= 1], ["💃", "10 classes", classesCame().length >= 10], ["🎵", "7 videos done", (S.moved || []).length >= 7],
    ["👟", "5,000-step day", Object.values(S.steps).some(v => v >= 5000)], ["🎯", "Joined a challenge", Object.keys(S.ch).length >= 1], ["🏅", "Finished a challenge", CHALLENGES.some(finished)],
    ["🏃‍♀️", "Walked 100 km", finished(CHALLENGES.find(c => c.id === "km100"))], ["▶️", "10 Learn videos", S.watched.length >= 10], ["💌", "Shared feedback", (S.sent || 0) >= 1],
  ];

  // ---------- shell ----------
  function render() {
    save();
    const app = $("#app"); app.replaceChildren();
    if (BOOTING && !me()) app.append(h("div", { class: "hero" }, h("span", { class: "logo-wrap" }, h("img", { class: "logo", style: "height:50px", src: LOGO, alt: "Zealver Clubs" })), h("p", { class: "sub", text: "Opening your Zealver app…" })));
    else if (!me()) app.append(betaBar(), setup());
    else if (isTrial() && daysLeft() < 1) app.append(betaBar(), trialEnded());
    else if (me().status === "new") app.append(betaBar(), welcomePay());
    else if (!["active", "trial"].includes(me().status)) app.append(betaBar(), suspended());
    else {
      app.append(betaBar(), h("div", { class: "top" },
        h("span", { class: "logo-wrap" }, h("img", { class: "logo", src: LOGO, alt: "Zealver Clubs" })),
        h("div", { class: "row", style: "gap:8px" }, h("span", { class: "chip", text: club().name }),
          h("button", { class: "pts", onclick: () => go("challenges"), "aria-label": `${points()} points, level ${level().name}` }, "⭐ ", String(points())))));
      const scr = h("div", { class: "screen", id: "scr" });
      if (!["home", "challenges", "lib", "shop", "me"].includes(S.tab)) S.tab = "home";
      scr.append(({ home, challenges, lib: learn, shop, me: profile })[S.tab]());
      app.append(scr);
      const T = [["home", "Home"], ["challenges", "Challenges"], ["lib", "Learn"], ["shop", "Shop"], ["me", "Profile"]];
      app.append(h("nav", { class: "tabs", "aria-label": "Main" }, T.map(([k, l]) =>
        h("button", { "aria-current": S.tab === k ? "page" : null, onclick: () => go(k) }, h("span", { html: ICONS[k], style: "display:grid" }), l))));
    }
    if (sheetK) app.append(sheet());
  }
  const go = t => { S.tab = t; sheetK = null; render(); $("#scr")?.scrollTo(0, 0); };
  const betaBar = () => h("div", { class: "beta" }, h("span", { text: "Beta version" }), h("button", { onclick: () => openSheet("feedback") }, "Send feedback"));

  // ---------- one-time setup (done by the Zealver team in class) ----------
  function setup() {
    const ph = h("input", { inputmode: "tel", autocomplete: "off", placeholder: "Member's 10-digit mobile number" });
    const err = h("p", { class: "err", role: "alert" });
    const submit = async () => {
      const n = ph.value.replace(/\D/g, "").slice(-10);
      if (n.length < 10) { err.textContent = "Please type the 10-digit mobile number."; return ph.focus(); }
      err.textContent = "Checking…";
      const r = await signIn({ phone: n });
      if (!r.ok) { err.textContent = r.error === "not-found" ? "This number isn't on the member list. Please check it with the Zealver office." : r.error === "phone-off" ? "Please use the member's personal app link." : "Couldn't connect. Please check the internet and try again."; return ph.focus(); }
      render(); toast(`Set up for ${first()} ✓`);
    };
    ph.addEventListener("keydown", e => { if (e.key === "Enter") submit(); });
    return h("div", { class: "screen", style: "display:grid;gap:16px;align-content:start;padding-top:28px" },
      h("span", { class: "logo-wrap", style: "justify-self:start" }, h("img", { class: "logo", style: "height:56px", src: LOGO, alt: "Zealver Clubs" })),
      h("h1", { class: "h", text: "Set up this phone" }),
      h("p", { class: "sub", text: "For the Zealver team: type the member's mobile number once. The app links to their club and stays signed in on this phone." }),
      h("label", { class: "field" }, h("span", { text: "Member's mobile number" }), ph), err,
      h("button", { class: "btn full", onclick: submit }, "Set up"),
      h("div", { class: "card lilac" }, h("strong", { text: "Beta test numbers" }),
        h("p", { style: "font-size:17px;white-space:pre-line", text: "9000000001 Andheri West\n9000000002 India Online Batch\n9000000003 South Mumbai\n9000000009 Expired membership (Andheri West)\n9000000007 Trial pass (Andheri West)\n9000000008 Trial pass ended (Andheri West)" }), h("p", { class: "note", text: "Real member numbers will come from Zoho." })));
  }
  // Refer a friend, option 2: the member gives her friend's details and the Zealver team contacts her.
  function referPanel() {
    const st = {}, name = h("input", { placeholder: "Friend's name", autocomplete: "off" }), ph = h("input", { inputmode: "tel", placeholder: "10-digit mobile number", autocomplete: "off" });
    const err = h("p", { class: "err", role: "alert" }), status = h("p", { class: "sub", role: "status" }), btn = h("button", { class: "btn full" }, "Send to Zealver");
    btn.addEventListener("click", async () => {
      const n = name.value.trim().slice(0, 60), num = ph.value.replace(/\D/g, "").slice(-10);
      if (!n) { err.textContent = "Please type your friend's name."; return name.focus(); }
      if (num.length < 10) { err.textContent = "Please type her 10-digit mobile number."; return ph.focus(); }
      if (st.ok !== "Yes") { err.textContent = "Please check with your friend first that we may contact her."; return; }
      err.textContent = ""; btn.disabled = true; btn.textContent = "Sending…";
      const entry = { type: "referral", at: new Date().toISOString(), member: me().name, club: club().name, friendName: n, friendPhone: num };
      const ok = await sendToTeam(entry);
      S.sent = (S.sent || 0) + 1; save();
      const again = h("button", { class: "btn line full", onclick: () => openSheet("refer") }, "＋ Refer another friend");
      if (ok) { btn.textContent = "Sent ✓"; status.textContent = `Thank you! The Zealver team will contact ${n} soon. 🙏 +10 points ⭐`; status.after(again); return; }
      status.textContent = "Last step: tap below to send her details to Zealver on WhatsApp.";
      btn.replaceWith(h("a", { class: "btn full", style: "background:#25D366;color:#fff", href: `https://wa.me/${ZEALVER_WA}?text=${encodeURIComponent(`Referral from ${first()} (${club().name}): ${n}, ${num}. She's happy to be contacted.`)}`, target: "_blank", rel: "noopener" }, "Send on WhatsApp"));
      status.after(again);
    });
    return [h("h2", { class: "h", text: "Refer a friend" }), h("p", { class: "sub", text: "Give us your friend's details and we'll contact her to book her free class." }),
      h("label", { class: "field" }, h("span", { text: "Her name" }), name), h("label", { class: "field" }, h("span", { text: "Her mobile number" }), ph),
      choiceField("Have you checked with her that we may contact her?", ["Yes"], st, "ok"), err, btn, status];
  }
  function trialEnded() {
    return h("div", { class: "hero" },
      h("span", { class: "logo-wrap" }, h("img", { class: "logo", style: "height:50px", src: LOGO, alt: "Zealver Clubs" })),
      h("div", { style: "font-size:56px", text: "💃" }),
      h("h1", { class: "h", text: `We loved having you, ${first()}!` }),
      h("p", { class: "sub", style: "font-size:19px", text: `Your free trial week ended on ${fmt(me().end, { day: "numeric", month: "long" })}. Join Zealver to keep coming to class and keep everything in this app.` }),
      pending().length ? h("div", { style: "text-align:left;width:100%" }, ...payCards()) : renewButton("Join Zealver now"),
      h("a", { class: "btn line full", href: joinLink(), target: "_blank", rel: "noopener" }, "Join Zealver on WhatsApp"),
      h("a", { class: "btn line full", href: "tel:+919152158933" }, "📞 Call +91 91521 58933"),
      h("button", { class: "btn line sm", onclick: () => openSheet("reset") }, "Zealver team: set up a different member"));
  }
  function trialBanner() {
    const m = me(), n = daysLeft();
    if (TODAY <= m.trialDate) return h("div", { class: "card lilac", style: "margin-top:14px" },
      h("strong", { style: "font-size:19px", text: "🎟️ Welcome to your Zealver trial!" }),
      h("p", { style: "font-size:17px", text: `Your trial class is ${m.trialDate === TODAY ? "today" : "on " + fmt(m.trialDate, { weekday: "long", day: "numeric", month: "long" })}. Try everything in the app until ${fmt(m.end, { day: "numeric", month: "long" })}.` }));
    return h("div", { class: "card orange", style: "margin-top:14px" },
      h("strong", { style: "font-size:19px", text: "💃 Loved your trial? Join Zealver" }),
      h("p", { style: "font-size:17px", text: `Keep coming to class and keep your challenges, points and steps. Your trial app is open for ${n} more day${n === 1 ? "" : "s"}.` }),
      pending().length ? null : renewButton("Join Zealver"),
      h("a", { class: "btn line full", href: "tel:+919152158933" }, "📞 Call +91 91521 58933"));
  }
  function suspended() {
    return h("div", { class: "hero" },
      h("span", { class: "logo-wrap" }, h("img", { class: "logo", style: "height:50px", src: LOGO, alt: "Zealver Clubs" })),
      h("div", { style: "font-size:56px", text: "🌷" }),
      h("h1", { class: "h", text: `We miss you, ${first()}!` }),
      h("p", { class: "sub", style: "font-size:19px", text: `Your ${me().type.toLowerCase()} ended on ${fmt(me().end, { day: "numeric", month: "long" })}. Renew below and the app opens again straight away.` }),
      pending().length ? h("div", { style: "text-align:left;width:100%" }, ...payCards()) : renewButton(),
      h("a", { class: "btn line full", href: "tel:+919152158933" }, "📞 Call +91 91521 58933"),
      h("button", { class: "btn line sm", onclick: () => openSheet("reset") }, "Zealver team: set up a different member"));
  }

  // ---------- Home: today's class, next class, my day, practice videos ----------
  const SAMPLE = () => h("span", { class: "chip orange", style: "font-size:13px;padding:0 8px", text: "Sample" });
  function planFor(d) {
    const sc = classOn(d);
    if (sc) return (sc.talk || sc.dance || sc.activity) ? { talk: sc.talk, dance: sc.dance, activity: sc.activity, instructor: sc.instructor, notes: sc.notes } : null;
    const c = club();
    if (c.events) return c.events[d] ? { dance: c.events[d] } : null;
    const list = me().club === "online" ? ONLINE_PLAN : ANDHERI_PLAN;
    const all = c.upcoming().concat(c.past()).sort(); const i = all.indexOf(d);
    return { ...list[(i < 0 ? 0 : i) % list.length], sample: true };
  }
  const BRING = {
    "in-person": ["💧 Water bottle", "👟 Comfortable shoes", "👓 Reading glasses"],
    online: ["🪑 A steady chair without wheels", "💧 Water bottle", "👓 Reading glasses", "📱 Phone or laptop, charged", "🏠 A little space around you"],
  };
  function classCard(d, big) {
    const c = club(), sc = classOn(d), z = sc?.zoom ? { url: sc.zoom } : c.mode === "online" ? ZOOM[d] : null, isToday = d === TODAY, p = planFor(d), going = S.going?.includes(d);
    return h("div", { class: "card " + (isToday ? "orange" : "") },
      h("div", { class: "row" }, h("div", { class: "ico", style: isToday ? "background:var(--surface)" : "", text: c.mode === "online" ? "💻" : "💃" }),
        h("div", { class: "grow" }, h("strong", { style: "font-size:20px", text: `${isToday ? "Today" : sday(d)}, ${sc?.start || c.start}` }),
          h("div", { class: "sub", text: sc?.venue || c.venue }))),
      big && p ? h("div", { style: "display:grid;gap:4px;font-size:17px" },
        p.talk ? h("div", {}, "🗣️ Health talk: ", h("strong", { text: p.talk })) : null,
        p.dance ? h("div", {}, "🎵 Dance: ", h("strong", { text: p.dance })) : null,
        p.activity ? h("div", {}, "🎨 Activity: ", h("strong", { text: p.activity })) : null,
        p.instructor ? h("div", {}, "👩‍🏫 With ", h("strong", { text: p.instructor })) : null,
        p.notes ? h("div", { class: "note", style: "font-size:16px", text: p.notes }) : null,
        p.sample ? h("div", {}, SAMPLE(), h("span", { class: "note", text: " Class plan to be confirmed by your instructor" })) : null) : null,
      big ? h("div", { class: "bring" }, h("strong", { text: "What to bring" }), ...(sc?.bring ? sc.bring.split(/[,\n]/).map(t => t.trim()).filter(Boolean) : (BRING[c.mode] || BRING["in-person"])).filter(t => !(t.includes("Reading glasses") && new Date(d + "T12:00:00").getDay() === 4)).map(t => h("div", { text: t }))) : null,
      big ? (going ? h("button", { class: "btn green full", onclick: () => { S.going = S.going.filter(x => x !== d); render(); } }, "✓ You're coming")
        : h("button", { class: "btn full", onclick: () => earn(() => { S.going = [...(S.going || []), d]; render(); }, "See you there! 💃") }, "I'm coming")) : null,
      big && isToday && z ? h("a", { class: "btn soft full", href: z.url, target: "_blank", rel: "noopener" }, "📹 Join on Zoom") : null,
      big && isToday && z?.id ? h("p", { class: "note", text: `Meeting ID ${z.id.replace(/(\d{3})(\d{4})(\d+)/, "$1 $2 $3")} · Passcode ${z.pw}` }) : null,
      big && isTrial() && c.address ? h("p", { class: "note", style: "font-size:16px", text: "📍 " + c.address }) : null,
      big && isTrial() && c.map ? h("a", { class: "btn line full", href: c.map, target: "_blank", rel: "noopener" }, "📍 Directions") : null);
  }
  function videoCard() {
    const v = todaysVideo(), done = (S.moved || []).includes(TODAY);
    return h("div", { class: "card" + (done ? " green" : "") },
      h("button", { class: "vid", style: "border:0;background:none;padding:0;text-align:left", onclick: () => openSheet("video", { ...v, long: true }) },
        h("span", { class: "thumb" }, h("img", { src: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, alt: "" }), h("span", { text: "▶ Play" }))),
      h("div", {}, h("strong", { style: "font-size:19px", text: v.t }), h("div", { class: "sub", text: v.s })),
      done ? h("button", { class: "btn green full", onclick: () => { S.moved = S.moved.filter(d => d !== TODAY); render(); } }, "✓ Completed today")
        : h("button", { class: "btn full", onclick: () => earn(() => { S.moved = [...(S.moved || []), TODAY]; render(); }, "Well done! 💃") }, "Mark as completed"));
  }
  const STEP_APPS = [
    ["fitbit", "⌚", "Fitbit", "Open the Fitbit app: today's steps are at the top of the Today screen."],
    ["google", "🤖", "Google Fit (Android)", "Open Google Fit: today's steps are on the Home screen."],
    ["samsung", "📱", "Samsung Health", "Open Samsung Health: today's steps are on the home screen."],
    ["apple", "🍎", "Apple Health (iPhone)", "Open the Health app, tap Summary, then Steps."],
  ];
  function stepsCard() {
    const n = S.steps[TODAY] || 0, pct = Math.min(100, Math.round(n / S.goal * 100)), src = STEP_APPS.find(a => a[0] === S.stepSrc);
    return h("div", { class: "card" },
      h("div", { class: "row sp" }, h("div", {}, h("b", { style: "font-family:var(--font-display);font-size:32px", text: n.toLocaleString("en-IN") }), h("span", { class: "sub", text: ` of ${S.goal.toLocaleString("en-IN")} steps` })),
        h("span", { style: "font-size:34px", text: n >= S.goal ? "🏅" : "👟" })),
      h("div", { class: "bar" + (n >= S.goal ? " green" : "") }, h("i", { style: `width:${pct}%` })),
      h("button", { class: "btn full" + (n ? " soft" : ""), onclick: () => openSheet("steps") }, n ? "Update today's steps" : "＋ Add today's steps"),
      src ? h("button", { class: "row", style: "border:0;background:none;padding:0;text-align:left;color:var(--muted);font-size:15px", onclick: () => openSheet("connect") }, `${src[1]} Steps from ${src[2]} · change`)
        : h("button", { class: "btn line full", onclick: () => openSheet("connect") }, "⌚ Connect Fitbit or phone"));
  }
  // ---------- rate the class: open from the start of class until 24 hours after it ends ----------
  const at = (d, t) => { const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(t); if (!m) return null; let hr = +m[1] % 12; if (/pm/i.test(m[3])) hr += 12;
    const x = new Date(d + "T00:00:00"); x.setHours(hr, +m[2], 0, 0); return x.getTime(); };
  const classEnd = d => { const c = club(), ends = c.time.match(/\d{1,2}:\d{2}(?:\s*(?:AM|PM))?/gi) || []; let t = ends[ends.length - 1] || c.start;
    if (!/AM|PM/i.test(t)) t += /PM/i.test(c.time) ? " PM" : " AM"; return at(d, t); };
  function rateableClass() {
    const c = club(), now = Date.now();
    if (isTrial()) { const t = me().trialDate; if (DEMO) return t <= TODAY ? t : null;
      const st0 = at(t, c.start), en0 = classEnd(t); return st0 && en0 && now >= st0 && now < en0 + DAY ? t : null; }
    if (DEMO) return c.past().concat(c.upcoming()).filter(d => d <= TODAY).sort().pop() || null;
    for (const d of [TODAY, iso(now - DAY)]) {
      if (!c.past().concat(c.upcoming()).includes(d)) continue;
      const st = at(d, c.start), en = classEnd(d); if (!st || !en) continue;
      if (now >= st && now < en + DAY) return d;
    }
    return null;
  }
  function rateCard() {
    const d = rateableClass(); if (!d) return null;
    const done = S.rated?.[d];
    if (done) return h("div", { class: "sec" }, h("div", { class: "card green" }, h("strong", { text: `✓ Thanks for rating ${isTrial() ? "your trial" : d === TODAY ? "today's" : "your"} class ${"⭐".repeat(done)}` })));
    const box = h("div", { class: "stars", role: "group", "aria-label": "Rate the class" }, [1, 2, 3, 4, 5].map(n => h("button", { "aria-label": `${n} of 5`, onclick: () => {
      S.rated = { ...(S.rated || {}), [d]: n };
      earn(() => { S.sent = (S.sent || 0) + 1; render(); }, "Thank you! 🙏");
      sendToTeam({ type: "session", at: new Date().toISOString(), member: me().name, club: club().name, classDate: d, rating: n });
    } }, "☆")));
    return h("div", { class: "sec" }, h("div", { class: "lbl", text: isTrial() ? "Rate your trial class" : d === TODAY ? "Rate today's class" : d === iso(Date.parse(TODAY + "T12:00:00") - DAY) ? "Rate yesterday's class" : `Rate your last class (${sday(d)})` }),
      h("div", { class: "card orange" }, h("strong", { style: "font-size:19px", text: "How did you enjoy it?" }), box));
  }
  function home() {
    const up = club().upcoming(), trial = isTrial() ? me().trialDate : null;
    const next = trial ? null : up.find(d => d > TODAY);
    const todayClass = trial ? null : up.includes(TODAY) && (DEMO || !(classEnd(TODAY) <= Date.now())) ? TODAY : null;
    const trialCard = trial && (trial > TODAY || (trial === TODAY && (DEMO || !(classEnd(TODAY) <= Date.now())))) ? trial : null;
    return h("div", {},
      h("h1", { class: "h", text: `${greet()}, ${first()} 🌸` }),
      h("p", { class: "sub", text: `${fmt(TODAY)} · ${club().name}` }),
      ...payCards(),
      isTrial() ? trialBanner() : daysLeft() <= 7 ? h("div", { class: "card orange", style: "margin-top:14px" }, h("strong", { text: `Membership renews in ${daysLeft()} day${daysLeft() === 1 ? "" : "s"}` }), h("p", { style: "font-size:16px", text: `On ${fmt(me().end, { day: "numeric", month: "long" })}.` }), pending().length ? null : renewButton("Renew now")) : null,
      todayClass ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "Today's class" }), classCard(todayClass, true)) : null,
      trialCard ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "Your trial class" }), classCard(trialCard, true)) : null,
      rateCard(),
      NEWS.length ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "Club news" }), ...NEWS.slice(0, 3).map(n => h("div", { class: "card lilac" },
        h("strong", { style: "font-size:18px", text: `${n.e} ${n.t}` }), n.b ? h("p", { style: "font-size:17px;white-space:pre-line", text: n.b }) : null))) : null,
      next ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "Next class" }), classCard(next, true)) : null,
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "Today's practice video" }), videoCard()),
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "My steps today" }), stepsCard()),
      h("div", { style: "height:24px" }));
  }
  const livePlayer = (list, title) => h("div", { class: "card", style: "padding:10px" },
    h("iframe", { class: "liveyt", src: `https://www.youtube-nocookie.com/embed/videoseries?list=${list}&rel=0&playsinline=1`, title, allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", allowfullscreen: true, loading: "lazy" }),
    h("p", { class: "note", text: "Updates by itself whenever Zealver posts a new video. Tap ☰ in the player to see the full list." }));
  const longCard = v => h("button", { class: "tile", style: "align-items:center", onclick: () => openSheet("video", { ...v, long: true }) },
    h("span", { class: "thumb", style: "width:120px;flex:none;aspect-ratio:16/9;border-radius:12px" }, h("img", { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, alt: "" })),
    h("div", { class: "grow" }, h("div", { class: "t", style: "font-size:16px", text: v.t }), h("div", { class: "s", text: v.s })));
  const followTile = ([e, t, s, u]) => h("a", { class: "tile", href: u, target: "_blank", rel: "noopener" }, h("div", { class: "ico", text: e }), h("div", { class: "grow" }, h("div", { class: "t", text: t }), h("div", { class: "s", text: s })), h("span", { "aria-hidden": "true", style: "color:var(--muted);font-size:22px", text: "›" }));
  const photoRail = ps => h("div", { class: "rail" }, ps.map(p => h("figure", { class: "ph" }, h("img", { src: p.src, alt: p.alt }), h("figcaption", { text: p.cap }))));
  const igRail = codes => h("div", { class: "rail" }, codes.map(code => { const i = DATA.ig.indexOf(code), p = DATA.photos[i % DATA.photos.length];
    return h("a", { class: "igcard", href: `https://www.instagram.com/reel/${code}/`, target: "_blank", rel: "noopener" },
      h("img", { src: p.src, alt: "" }), h("span", { class: "igbadge", text: "▶ Reel" }),
      h("span", { class: "igfoot" }, h("strong", { text: "@zealverclubs" }), h("span", { text: "Watch on Instagram ↗" }))); }));
  const guideTile = g => h("a", { class: "tile", href: `https://www.zealverclubs.com/knowledge-hub/guides/${g.slug}`, target: "_blank", rel: "noopener" },
    h("div", { class: "ico", text: GUIDE_ICON(g) }), h("div", { class: "grow" }, h("div", { class: "t", text: g.t }), h("div", { class: "s", text: (g.tag ? g.tag + " · " : "") + g.d.slice(0, 90) + (g.d.length > 90 ? "…" : "") })));
  const productTile = p => h("a", { class: "tile", style: "align-items:flex-start", href: `https://www.amazon.in/dp/${p.asin}?tag=zealverclubs-21`, target: "_blank", rel: "noopener sponsored" },
    h("div", { class: "ico", text: { "Safety at home": "🏠", "Kitchen": "🍳", "Comfort and sleep": "😴", "Pantry": "🥜", "Moving and strength": "💪", "Music and company": "🎶", "Wearables": "⌚", "Teeth and mouth": "🦷" }[p.cat] || "🛍️" }),
    h("div", { class: "grow" }, h("div", { class: "t", style: "font-size:17px", text: p.n }), h("div", { class: "s", text: p.why }), h("span", { class: "chip orange", style: "margin-top:6px", text: "View on Amazon ↗" })));
  const recipeTile = r => h("a", { class: "tile", href: `https://www.zealverclubs.com/knowledge-hub/recipes/${r.slug}`, target: "_blank", rel: "noopener" },
    h("div", { class: "ico", text: "🍲" }), h("div", { class: "grow" }, h("div", { class: "t", text: r.t }), h("div", { class: "s", text: (r.tag ? r.tag + " · " : "") + r.d.slice(0, 90) + (r.d.length > 90 ? "…" : "") })));

  function activitySummary() {
    const days = Object.keys(S.log), last30 = days.filter(d => d > iso(Date.now() - 30 * DAY)), mins = last30.reduce((s, d) => s + (+S.log[d].mins || 0), 0);
    return h("div", { class: "sec" }, h("div", { class: "lbl" }, "My activities", h("button", { onclick: () => openSheet("activity") }, "See all")),
      h("button", { class: "stat", style: "border:0;background:none;padding:0;width:100%", onclick: () => openSheet("activity") },
        h("div", {}, h("b", { text: String(S.attended.length) }), h("span", { text: "classes attended" })),
        h("div", {}, h("b", { text: String(last30.length) }), h("span", { text: "active days this month" })),
        h("div", {}, h("b", { text: String(mins) }), h("span", { text: "active minutes" }))));
  }

  // ---------- Challenges: points, challenges to join, badges ----------
  const lastDays = n => Array.from({ length: n }, (_, i) => iso(Date.parse(TODAY + "T12:00:00") - (n - 1 - i) * DAY));
  function weekBars() {
    const days = lastDays(7), max = Math.max(5000, ...days.map(d => S.steps[d] || 0));
    return h("div", { class: "week", role: "img", "aria-label": "Steps for the last 7 days" }, days.map(d => { const v = S.steps[d] || 0;
      return h("div", { class: (v >= 5000 ? "hit " : "") + (d === TODAY ? "today" : "") }, h("i", { style: `height:${Math.max(4, Math.round(v / max * 90))}px` }), fmt(d, { weekday: "narrow" })); }));
  }
  function journey(km) {
    const pct = Math.min(1, km / 85), x = 20 + pct * 300;
    return h("div", { class: "journey", html: `<svg viewBox="0 0 340 70" role="img" aria-label="Walk ${Math.round(pct * 100)} percent done"><path d="M20 50 C 90 10, 150 70, 220 30 S 300 40, 320 20" fill="none" stroke="var(--line)" stroke-width="6" stroke-linecap="round"/><path d="M20 50 C 90 10, 150 70, 220 30 S 300 40, 320 20" fill="none" stroke="var(--green)" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="${pct * 100} 100"/><circle cx="20" cy="50" r="6" fill="var(--green)"/><circle cx="320" cy="20" r="7" fill="var(--surface)" stroke="var(--green)" stroke-width="3"/><text x="20" y="68" font-size="12" fill="var(--muted)" text-anchor="middle">Mumbai</text><text x="318" y="42" font-size="12" fill="var(--muted)" text-anchor="end">Lonavala</text><text x="${x}" y="14" font-size="16" text-anchor="middle">👟</text></svg>` });
  }
  // ---------- challenge crews: who else is doing each challenge (SAMPLE members for the demo, from all Zealver clubs) ----------
  const CLUB_NAMES = ["Andheri West", "South Mumbai", "India Online Batch"];
  const CREW = ["Meena", "Kamla", "Rekha", "Sushma", "Anita", "Usha", "Shobha", "Neelam", "Padma", "Veena", "Geeta", "Saroj", "Nirmala", "Kusum", "Pushpa", "Vimala",
    "Sudha", "Leela", "Hema", "Malti", "Radha", "Savita", "Jyoti", "Indu"].map((n, i) => ({ id: "m" + i, name: n, club: CLUB_NAMES[(i * 7) % 3], seed: i }));
  // Drawn faces with different skin, hair, clothes and glasses, so each person looks different.
  function face(seed) {
    const skin = ["#C98B62", "#B07A55", "#E0AC82", "#8D5B3E", "#D49A6A"][seed % 5], hair = ["#B9B9C0", "#2E2522", "#7A7A82", "#E2E2E6", "#4A3A33"][(seed * 3) % 5];
    const top = ["#F07F1A", "#2E8657", "#7C4DBA", "#C0394F", "#1F7AB8", "#D4A017"][(seed * 5) % 6], bun = seed % 3 !== 1, specs = seed % 4 === 2, bindi = seed % 2 === 0;
    return `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" fill="#FFE9D6"/><path d="M12 64c2-12 9-18 20-18s18 6 20 18z" fill="${top}"/><path d="M27 39h10v9H27z" fill="${skin}"/>${bun ? `<circle cx="32" cy="13" r="7" fill="${hair}"/>` : `<path d="M18 30c-2 8 0 14 2 16h24c2-2 4-8 2-16z" fill="${hair}"/>`}<ellipse cx="32" cy="29" rx="12" ry="13" fill="${skin}"/><path d="M20 29c0-10 5-15 12-15s12 5 12 15c-3-6-7-9-12-9s-9 3-12 9z" fill="${hair}"/>${bindi ? `<circle cx="32" cy="24.5" r="1.4" fill="#C0394F"/>` : ""}<circle cx="27.5" cy="29.5" r="1.4" fill="#3A2A22"/><circle cx="36.5" cy="29.5" r="1.4" fill="#3A2A22"/>${specs ? `<g fill="none" stroke="#3A2A22" stroke-width="1.2"><circle cx="27.5" cy="29.5" r="3.6"/><circle cx="36.5" cy="29.5" r="3.6"/><path d="M31 29.5h2"/></g>` : ""}<path d="M28 35q4 3.5 8 0" stroke="#7A3B2A" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;
  }
  const hashN = t => [...t].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  // Each challenge gets its own mix of people and made-up progress (sample data).
  function crewFor(c) {
    return (CREWS[c.id] || []).map(m => ({ ...m, club: CLUBS[m.club]?.name || m.club }));
  }
  const showP = (c, v) => !v ? "Just joined" : c.unit === "km" ? `${v} km` : `Day ${Math.min(v, c.goal)} of ${c.goal}`;
  function leaderboard(c) {
    const rows = crewFor(c).map(m => ({ ...m, me: false }));
    if (S.ch[c.id]) rows.push({ id: "me", name: `${first()} (you)`, club: club().name, seed: -1, p: progress(c), me: true });
    return rows.sort((a, b) => b.p - a.p);
  }
  const faceEl = (m, size) => h("span", { class: "fc", style: `width:${size}px;height:${size}px`, html: m.seed < 0 ? AVATAR : face(m.seed) });
  function crewRow(c) {
    const crew = crewFor(c), joined = !!S.ch[c.id], n = crew.length + (joined ? 1 : 0);
    if (!n) return h("div", { class: "crew" }, h("span", { class: "grow", style: "text-align:left" }, h("strong", { text: "Be the first to join 🌟" }), h("span", { class: "s", text: "Others from your club will see you're in." })));
    return h("button", { class: "crew", onclick: () => openSheet("crew", c.id) },
      h("span", { class: "stack" }, crew.slice(0, 5).map(m => faceEl(m, 34))),
      h("span", { class: "grow", style: "text-align:left" }, h("strong", { text: `${n} members doing this` }), h("span", { class: "s", text: "See who's in ›" })));
  }
  function buddyRow(c) {
    const crew = crewFor(c); if (!crew.length) return null; const b = crew[hashN(c.id + first()) % crew.length];
    return h("div", { class: "row buddy" }, faceEl(b, 44),
      h("div", { class: "grow" }, h("strong", { text: `Your buddy: ${b.name}` }), h("div", { class: "s", text: `${b.club} · ${showP(c, b.p)}` })));
  }
  // Who's in: faces, first names and clubs only. No ranks or progress, so nobody feels behind; the point is "you're not alone".
  function crewPanel(id) {
    const c = CHALLENGES.find(x => x.id === id), rows = crewFor(c).slice();
    if (S.ch[c.id]) rows.push({ id: "me", name: `${first()} (you)`, club: club().name, seed: -1, me: true });
    rows.sort((x, y) => x.name.localeCompare(y.name));
    return [h("h2", { class: "h", text: `${c.e} ${c.t}` }),
      h("p", { class: "sub", text: `${rows.length} members from all Zealver clubs are doing this together.` }),
      h("div", { class: "lbl", text: "Who's in" }),
      h("div", { class: "list" }, rows.map(m => h("div", { class: "tile" + (m.me ? " me" : "") }, faceEl(m, 44),
        h("div", { class: "grow" }, h("div", { class: "t", text: m.name }), h("div", { class: "s", text: m.club }))))),
      h("p", { class: "note", text: "Only first names and clubs are shown." })];
  }
  // Join rules: at most 2 challenges at a time, and only one walking challenge at a time.
  const WALKING = ["walk", "steps", "km100"];
  const activeCh = () => CHALLENGES.filter(x => S.ch[x.id] && !finished(x));
  // Two kinds of challenge, one of each at a time: a Walking challenge and a Wellness challenge (dance, balance or food).
  const CH_GROUPS = [
    { id: "walking", e: "🚶‍♀️", t: "Walking challenge", sub: "Pick one walking plan.", ids: WALKING },
    { id: "wellness", e: "✨", t: "Wellness challenge", sub: "Pick one: dance, balance or food.", ids: ["dance", "balance", "plate"] },
  ];
  const groupOf = c => CH_GROUPS.find(g => g.ids.includes(c.id));
  function joinBlock(c) {
    const g = groupOf(c), cur = activeCh().find(x => g.ids.includes(x.id));
    return cur ? `You're already doing a ${g.t.toLowerCase()}: ${cur.t}. Finish or leave it first, then pick another.` : null;
  }
  function challengeCard(c) {
    const st = S.ch[c.id], p = progress(c), done = finished(c), today = (st?.days || []).includes(TODAY);
    let action = null;
    const curInGroup = !st && activeCh().find(x => groupOf(x) === groupOf(c));
    if (curInGroup) action = h("button", { class: "btn line full", onclick: () => openSheet("chswitch", { from: curInGroup.id, to: c.id }) }, "Switch to this challenge");
    else if (!st) action = h("button", { class: "btn full", onclick: () => { const why = joinBlock(c); if (why) return openSheet("chlimit", why);
      S.ch[c.id] = { start: TODAY, days: [] }; render(); toast("You're in! 💪"); } }, "Join challenge");
    else if (done) action = h("p", { style: "font-weight:700;color:var(--green)", text: "Finished! 🏅 +50 points" });
    else if (c.auto === "video") action = h("button", { class: "btn soft full", onclick: () => go("home") }, (S.moved || []).includes(TODAY) ? "✓ Done today" : "Go to today's video");
    else if (c.days && TODAY > addDays(st.start, c.days - 1)) action = h("div", { style: "display:grid;gap:8px" },
      h("p", { style: "font-size:17px", text: `Time's up: you walked ${p} km in ${c.days} days. Well done for every step!` }),
      h("button", { class: "btn full", onclick: () => { S.ch[c.id] = { start: TODAY, days: [] }; render(); toast("New start! 💪"); } }, "Start again"));
    else if (c.auto) action = h("button", { class: "btn soft full", onclick: () => openSheet("steps") }, "Add today's steps");
    else action = today ? h("button", { class: "btn green full", onclick: () => { st.days = st.days.filter(d => d !== TODAY); render(); } }, "✓ Done today")
      : h("button", { class: "btn full", onclick: () => earn(() => { st.days = [...st.days, TODAY]; render(); }, "Well done!") }, "I did it today");
    return h("div", { class: "card" + (st ? " green" : "") },
      h("div", { class: "row" }, h("div", { class: "ico", style: st ? "background:var(--surface)" : "", text: c.e }),
        h("div", { class: "grow" }, h("strong", { style: "font-size:19px", text: c.t }), h("div", { class: "sub", style: "font-size:15px", text: c.days ? `${c.goal} ${c.unit} in ${c.days} days` : `${c.goal} ${c.unit}` }))),
      h("p", { style: "font-size:17px", text: c.how }),
      crewRow(c),
      st ? h("div", { style: "display:grid;gap:6px" },
        h("span", { class: "sub", style: "font-size:15px", text: `${p} of ${c.goal} ${c.unit}` + (c.days && !done ? ` · ${Math.max(0, Math.round((Date.parse(addDays(st.start, c.days - 1)) - Date.parse(TODAY)) / DAY) + 1)} days left, including today` : "") }),
        h("div", { class: "bar green" }, h("i", { style: `width:${Math.min(100, p / c.goal * 100)}%` })),
        c.auto === "steps" ? weekBars() : null) : null,
      action,
      c.slug ? h("a", { style: "color:var(--orange);font-weight:700;font-size:16px", href: `https://www.zealverclubs.com/knowledge-hub/guides/${c.slug}`, target: "_blank", rel: "noopener" }, "Read the guide ↗") : null,
      st && !done ? h("button", { class: "leave", onclick: () => { delete S.ch[c.id]; render(); toast("You left the challenge"); } }, "Leave this challenge") : null);
  }
  const badge = ([e, t, got]) => h("div", { class: "badge" + (got ? "" : " locked") }, h("div", { class: "m", text: e }), t);
  function challenges() {
    const p = points(), L = level(p);
    const done = CHALLENGES.filter(finished);
    const groupSec = g => { const cur = activeCh().find(x => g.ids.includes(x.id));
      return h("div", { class: "sec" }, h("div", { class: "lbl", text: `${g.e} ${g.t}` }),
        h("p", { class: "sub", text: g.sub }),
        h("div", { class: "list" }, (cur ? [cur] : []).concat(CHALLENGES.filter(x => g.ids.includes(x.id) && x !== cur && !finished(x))).map(challengeCard))); };
    return h("div", {},
      h("h1", { class: "h", text: "Challenges" }),
      h("p", { class: "sub", text: "Do one walking challenge and one wellness challenge, together with members from every Zealver club." }),
      h("div", { class: "sec" }, h("div", { class: "lbl" }, "My points", h("button", { onclick: () => openSheet("points") }, "How to earn")),
        h("div", { class: "card orange" },
          h("div", { class: "row sp" }, h("strong", { style: "font-size:22px", text: `⭐ ${p.toLocaleString("en-IN")} points` }), h("span", { class: "chip", style: "background:var(--surface)", text: L.name })),
          L.next ? h("div", { class: "bar" }, h("i", { style: `width:${Math.round((p - L.from) / (L.next[1] - L.from) * 100)}%` })) : null,
          h("p", { class: "sub", style: "font-size:16px", text: L.next ? `${L.next[1] - p} more points to reach ${L.next[0]}` : "You're a Zealver Star! 🌟" }))),
      ...CH_GROUPS.map(groupSec),
      done.length ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "Finished" }), h("div", { class: "list" }, done.map(challengeCard))) : null,
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "My badges" }), h("div", { class: "badges" }, BADGES().map(badge))),
      h("div", { style: "height:24px" }));
  }
  function stepsPanel() {
    const src = STEP_APPS.find(a => a[0] === S.stepSrc);
    const inp = h("input", { inputmode: "numeric", placeholder: "e.g. 4200", value: S.steps[TODAY] || "" });
    const err = h("p", { class: "err", role: "alert" });
    return [h("h2", { class: "h", text: "Today's steps" }),
      h("p", { class: "sub", text: src ? src[3] : "Open your step counter app and type today's total." }),
      h("label", { class: "field" }, h("span", { text: "Steps today" }), inp), err,
      h("button", { class: "btn full", onclick: () => {
        const n = parseInt(String(inp.value).replace(/\D/g, ""), 10);
        if (!(n >= 0 && n <= 60000)) { err.textContent = "Please type a number of steps, like 4200."; return; }
        earn(() => { S.steps[TODAY] = n; closeSheet(); }, n >= S.goal ? "Goal reached! 🏅" : "Saved ✓");
      } }, "Save"),
      h("div", { class: "field" }, h("span", { text: "My daily goal" }),
        h("div", { class: "seg big3" }, [3000, 5000, 7000].map(g => h("button", { "aria-pressed": S.goal === g ? "true" : "false", onclick: () => { S.goal = g; openSheet("steps"); } }, g.toLocaleString("en-IN")))))];
  }
  function connectPanel() {
    return [h("h2", { class: "h", text: "Where do you count your steps?" }),
      h("div", { class: "list" }, STEP_APPS.map(([k, e, t, s]) => h("button", { class: "tile", style: S.stepSrc === k ? "border:2px solid var(--orange)" : "", onclick: () => { S.stepSrc = k; openSheet("steps"); } },
        h("div", { class: "ico", text: e }), h("div", { class: "grow" }, h("div", { class: "t", text: t }), h("div", { class: "s", text: s }))))),
      h("p", { class: "note", text: "Automatic step syncing isn't switched on yet. For now, copy today's number from your step app: it takes a few seconds." })];
  }
  function pointsPanel() {
    const L = level();
    return [h("h2", { class: "h", text: "How to earn points" }),
      h("dl", { class: "kv" }, ...[["Come to class (tap I'm coming)", "20"], ["Complete today's video", "10"], ["Challenge day done", "15"], ["Finish a challenge", "50"], ["Monthly check-in", "20"], ["Share feedback", "10"], ["Watch a Learn video", "5"], ["Every 1,000 steps", "2"]]
        .flatMap(([a, b]) => [h("dt", { text: a }), h("dd", { text: `+${b}` })])),
      h("div", { class: "lbl", text: "Levels" }),
      h("div", { class: "list" }, LEVELS.map(([n, at]) => h("div", { class: "row sp", style: "font-size:18px" + (n === L.name ? ";color:var(--orange);font-weight:700" : "") }, h("span", { text: n }), h("span", { text: `${at.toLocaleString("en-IN")} points` }))))];
  }

  // ---------- Shop: Dr Namrata's recommendations by topic ----------
  const SHOP_TOPICS = [
    ["Safety at home", "🏠", "Stay safe from falls"], ["Moving and strength", "💪", "Exercise and mobility"], ["Comfort and sleep", "😴", "Rest and comfort"],
    ["Kitchen", "🍳", "Cook healthy, easily"], ["Pantry", "🥜", "Healthy food to stock"], ["Teeth and mouth", "🦷", "Mouth care"],
    ["Music and company", "🎶", "Music and staying connected"], ["Wearables", "⌚", "Track your health"],
  ];
  // Search Zealver's picks as you type; "Search on Amazon" opens Amazon India with the same words (Zealver's tag earns the commission).
  const amazonSearch = q => `https://www.amazon.in/s?k=${encodeURIComponent(q)}&tag=zealverclubs-21`;
  function shopSearch() {
    const inp = h("input", { type: "search", placeholder: "Search, e.g. walking shoes, pill box", "aria-label": "Search the shop", value: S.shopQ || "", enterkeyhint: "search" });
    const out = h("div", { style: "display:grid;gap:10px" });
    const draw = () => {
      const q = inp.value.trim(); S.shopQ = q; save();
      if (!q) return out.replaceChildren();
      const words = q.toLowerCase().split(/\s+/);
      const hits = DATA.products.filter(p => { const t = `${p.n} ${p.why} ${p.cat}`.toLowerCase(); return words.every(w => t.includes(w)); }).slice(0, 8);
      out.replaceChildren(...[
        hits.length ? h("div", { class: "lbl", text: `Zealver picks (${hits.length})` }) : h("p", { class: "sub", text: `No Zealver picks for “${q}” yet.` }),
        hits.length ? h("div", { class: "list" }, hits.map(productTile)) : null,
        h("a", { class: "btn full", href: amazonSearch(q), target: "_blank", rel: "noopener sponsored" }, `🔍 Search Amazon for “${q}”`)].filter(Boolean));
    };
    inp.addEventListener("input", draw);
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && inp.value.trim()) window.open(amazonSearch(inp.value.trim()), "_blank", "noopener"); });
    draw();
    return h("div", { class: "sec" }, h("div", { class: "field" }, inp), out);
  }
  function shop() {
    const g = S.shopCat;
    if (g) {
      const t = SHOP_TOPICS.find(x => x[0] === g) || [g, "🛍️", ""];
      return h("div", {},
        h("button", { class: "btn line sm", style: "margin-top:8px", onclick: () => { S.shopCat = null; render(); $("#scr")?.scrollTo(0, 0); } }, "‹ All topics"),
        h("h1", { class: "h", text: `${t[1]} ${g}` }), h("p", { class: "sub", text: t[2] }),
        h("div", { class: "sec" }, h("div", { class: "list" }, DATA.products.filter(p => p.cat === g).map(productTile))),
        h("p", { class: "note", style: "margin-top:14px", text: "As an Amazon Associate, Zealver Clubs earns a small commission on qualifying purchases, at no extra cost to you." }),
        h("div", { style: "height:24px" }));
    }
    const picks = SHOP_TOPICS.map(t => DATA.products.find(p => p.cat === t[0])).filter(Boolean).slice(0, 4);
    return h("div", {},
      h("h1", { class: "h", text: "Shop" }),
      h("p", { class: "sub", text: "Things Zealver recommends, chosen for women 60+. Search, or tap a topic." }),
      shopSearch(),
      h("div", { class: "sec" }, h("div", { class: "topics" }, SHOP_TOPICS.filter(t => DATA.products.some(p => p.cat === t[0])).map(([k, e, d]) =>
        h("button", { class: "topic", onclick: () => { S.shopCat = k; render(); $("#scr")?.scrollTo(0, 0); } }, h("span", { class: "te", text: e }), h("strong", { text: k }), h("span", { class: "tc", text: `${DATA.products.filter(p => p.cat === k).length} products` }))))),
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "Zealver's top picks" }), h("div", { class: "list" }, picks.map(productTile))),
      h("div", { class: "sec" }, h("a", { class: "btn soft full", href: "https://www.zealverclubs.com", target: "_blank", rel: "noopener" }, "🌐 Read more on zealverclubs.com")),
      h("p", { class: "note", style: "margin-top:14px", text: "As an Amazon Associate, Zealver Clubs earns a small commission on qualifying purchases, at no extra cost to you." }),
      h("div", { style: "height:24px" }));
  }

  // ---------- My Activities ----------
  function activities() {
    const c = club(), days = Object.keys(S.log).sort().reverse(), past = c.past();
    const last30 = days.filter(d => d > iso(Date.now() - 30 * DAY));
    const mins = last30.reduce((s, d) => s + (+S.log[d].mins || 0), 0);
    return h("div", {},
      h("h1", { class: "h", text: "My Activities" }),
      S.samples ? h("div", { class: "card orange", style: "margin-top:12px" }, h("div", {}, SAMPLE(), h("span", { style: "font-size:16px", text: " These first entries are examples so you can see how it looks." })),
        h("button", { class: "btn line sm", onclick: () => { S.log = {}; S.attended = []; S.steps = {}; S.samples = false; render(); } }, "Clear the examples")) : null,
      h("div", { class: "sec" }, h("div", { class: "stat" },
        h("div", {}, h("b", { text: String(S.attended.length) }), h("span", { text: "classes attended" })),
        h("div", {}, h("b", { text: String(last30.length) }), h("span", { text: "active days this month" })),
        h("div", {}, h("b", { text: String(mins) }), h("span", { text: "active minutes this month" })))),
      days.length ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "Days I was active" }), h("div", { class: "list" }, days.slice(0, 10).map(d => { const l = S.log[d]; return h("button", { class: "tile", onclick: () => openSheet("log", d) },
          h("div", { class: "ico", text: ACT[(l.acts || ["other"])[0]][1] }),
          h("div", { class: "grow" }, h("div", { class: "t", text: d === TODAY ? "Today" : sday(d) }), h("div", { class: "s", text: (l.acts || []).map(k => ACT[k][2]).join(", ") + (l.mins ? ` · ${l.mins} min` : "") + (l.feel ? ` · felt ${l.feel.toLowerCase()}` : "") }))); }))) : null,
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "My club" }),
        h("div", { class: "card lilac" },
          h("strong", { style: "font-size:20px", text: c.name }),
          h("dl", { class: "kv", style: "margin:0" }, h("dt", { text: "When" }), h("dd", { text: c.days }), h("dt", { text: "Time" }), h("dd", { text: c.time }), h("dt", { text: "Where" }), h("dd", { text: c.venue }), h("dt", { text: "Instructor" }), h("dd", { text: "Zealver certified instructor" })),
          c.address ? h("p", { class: "note", text: c.address }) : null,
          c.map ? h("a", { class: "btn soft full", href: c.map, target: "_blank", rel: "noopener" }, "📍 Directions") : null)),
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "Coming up" }), h("div", { class: "list" }, c.upcoming().map(d => classCard(d, true)))),
      past.length ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "Classes I attended" }),
        h("div", { class: "card" }, h("p", { class: "note", text: "Tap the classes you came to. Later this fills in by itself from Zealver's attendance register." }),
          h("div", { class: "cal" }, past.slice().reverse().map(d => { const on = S.attended.includes(d); return h("button", { class: "row", style: "border:0;background:none;padding:6px 0;text-align:left", "aria-pressed": on ? "true" : "false", onclick: () => { S.attended = on ? S.attended.filter(x => x !== d) : [...S.attended, d]; render(); } },
            h("span", { class: "dot" + (on ? " on" : "") }), h("span", { class: "grow", style: "font-size:18px", text: sday(d) }), h("span", { class: on ? "chip green" : "chip", text: on ? "Attended" : "Tap if you came" })); })))) : null,
      h("div", { style: "height:24px" }));
  }

  // ---------- Learn ----------
  function learn() {
    const cat = ["watch", "read", "recipes"].includes(S.libCat) ? S.libCat : "watch";
    const az = (a, b) => a.t.localeCompare(b.t, "en", { sensitivity: "base" });
    let body;
    if (cat === "read") {
      const sub = S.readSub || "guides";
      const toggle = h("div", { class: "seg", role: "group", "aria-label": "Read" }, [["guides", `Guides (${DATA.guides.length})`], ["topics", `Topics (${DATA.topics.length})`]].map(([k, l]) => h("button", { "aria-pressed": sub === k ? "true" : "false", onclick: () => { S.readSub = k; render(); } }, l)));
      if (sub === "guides") body = h("div", { style: "display:grid;gap:12px" }, toggle, h("p", { class: "sub", text: "Step-by-step guides, A to Z, reviewed by Dr Namrata Bagaria." }), azList(DATA.guides.slice().sort(az), guideTile));
      else body = h("div", { style: "display:grid;gap:12px" }, toggle, h("p", { class: "sub", text: "Short reads on healthy ageing, A to Z." }), azList(DATA.topics.slice().sort(az), topicTile));
    } else if (cat === "recipes") {
      const order = ["Breakfast", "Main", "Soup", "Salad", "Snack", "Dessert"];
      const groups = [...new Set(DATA.recipes.map(r => r.tag))].sort((a, b) => (order.indexOf(a) + 99) % 99 - (order.indexOf(b) + 99) % 99);
      const g = groups.includes(S.recipeCat) ? S.recipeCat : groups[0];
      body = h("div", { style: "display:grid;gap:12px" },
        h("div", { class: "seg", role: "group", "aria-label": "Recipe topics" }, groups.map(k => h("button", { "aria-pressed": g === k ? "true" : "false", onclick: () => { S.recipeCat = k; render(); } }, `${k} (${DATA.recipes.filter(r => r.tag === k).length})`))),
        h("div", { class: "list" }, DATA.recipes.filter(r => r.tag === g).sort(az).map(recipeTile)));
    } else {
      const sub = S.vCat || "all";
      body = h("div", { style: "display:grid;gap:12px" },
        h("div", { class: "lbl", text: "Latest on Zealver YouTube" }), livePlayer(YT_LIVE.all, "Latest Zealver videos"),
        h("div", { class: "lbl", text: "Long episodes" }),
        h("div", { class: "list" }, DATA.podcast.concat(DATA.dance).map(longCard)),
        h("div", { class: "lbl", text: "Short episodes, by topic" }),
        h("div", { class: "seg", role: "group", "aria-label": "Video topics" }, VCATS.map(([k, l]) => h("button", { "aria-pressed": sub === k ? "true" : "false", style: "font-size:15px;padding:4px 12px", onclick: () => { S.vCat = k; render(); } }, l))),
        h("div", { class: "vgrid" }, DATA.vids.filter(v => sub === "all" || v.c === sub || (sub === "Recipes" && v.c.startsWith("Recipes"))).slice().reverse().map(vidCard)),
        h("p", { class: "note", text: "New videos appear here as they go live on the Zealver YouTube channel." }));
    }
    const browse = h("div", {},
      h("div", { class: "sec" }, h("div", { class: "seg big3", role: "group", "aria-label": "Sections" }, [["watch", "▶ Watch"], ["read", "📖 Read"], ["recipes", "🍲 Recipes"]].map(([k, l]) => h("button", { "aria-pressed": cat === k ? "true" : "false", onclick: () => { S.libCat = k; render(); $("#scr")?.scrollTo(0, 0); } }, l)))),
      h("div", { class: "sec" }, body));
    return h("div", {},
      h("h1", { class: "h", text: "Learn" }),
      learnSearch(browse),
      browse,
      h("div", { style: "height:24px" }));
  }
  // One search across videos, guides, topics and recipes. While searching, the sections below are hidden.
  function learnSearch(browse) {
    const inp = h("input", { type: "search", placeholder: "Search, e.g. sugar, knees, sleep", "aria-label": "Search Learn", value: S.learnQ || "", enterkeyhint: "search" });
    const out = h("div", { style: "display:grid;gap:12px" });
    const match = (q, ...t) => { const x = t.join(" ").toLowerCase(); return q.every(w => x.includes(w)); };
    const draw = () => {
      const raw = inp.value.trim(); S.learnQ = raw; save(); browse.hidden = !!raw;
      if (!raw) return out.replaceChildren();
      const q = raw.toLowerCase().split(/\s+/);
      const longs = DATA.podcast.concat(DATA.dance).filter(v => match(q, v.t, v.s || ""));
      const shorts = DATA.vids.filter(v => match(q, v.t, v.c)).slice().reverse();
      const guides = DATA.guides.filter(g => match(q, g.t, g.d, g.tag || ""));
      const topics = DATA.topics.filter(t => match(q, t.t, t.d, t.tag || ""));
      const recipes = DATA.recipes.filter(r => match(q, r.t, r.d, r.tag || ""));
      const n = longs.length + shorts.length + guides.length + topics.length + recipes.length;
      const group = (label, items, el) => items.length ? [h("div", { class: "lbl", text: `${label} (${items.length})` }), el] : [];
      out.replaceChildren(
        h("p", { class: "sub", text: n ? `${n} result${n === 1 ? "" : "s"} for “${raw}”` : `Nothing found for “${raw}”. Try another word.` }),
        ...group("Videos", longs.concat(shorts), h("div", { style: "display:grid;gap:12px" }, ...(longs.length ? [h("div", { class: "list" }, longs.map(longCard))] : []), ...(shorts.length ? [h("div", { class: "vgrid" }, shorts.map(vidCard))] : []))),
        ...group("Guides", guides, h("div", { class: "list" }, guides.map(guideTile))),
        ...group("Topics", topics, h("div", { class: "list" }, topics.map(topicTile))),
        ...group("Recipes", recipes, h("div", { class: "list" }, recipes.map(recipeTile))));
    };
    inp.addEventListener("input", draw);
    queueMicrotask(draw);
    return h("div", { class: "sec" }, h("div", { class: "field" }, inp), out);
  }
  function azList(items, tileFn) {
    const out = []; let last = "";
    for (const it of items) { const L = it.t[0].toUpperCase(); if (L !== last) { out.push(h("div", { class: "azl", text: L })); last = L; } out.push(tileFn(it)); }
    return h("div", { class: "list" }, out);
  }
  const TOPIC_ICON = { "Food & energy": "🥗", "Bones & strength": "🦴", "Healthy ageing": "🌸", "Movement": "💃", "Memory": "🧠", "Rest": "😴", "Balance & safety": "🦶" };
  const topicTile = t => h("a", { class: "tile", href: `https://www.zealverclubs.com/knowledge-hub/topics/${t.slug}`, target: "_blank", rel: "noopener" },
    h("div", { class: "ico", text: TOPIC_ICON[t.tag] || "📘" }), h("div", { class: "grow" }, h("div", { class: "t", text: t.t }), h("div", { class: "s", text: (t.tag ? t.tag + " · " : "") + t.d.slice(0, 90) + (t.d.length > 90 ? "…" : "") })));
  function vidCard(v) {
    const seen = S.watched.includes(v.id);
    const card = h("button", { class: "vid", style: "border:0;background:none;padding:0;text-align:left", onclick: () => openSheet("video", v) },
      h("span", { class: "thumb" }, h("img", { src: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, alt: "",
        // YouTube serves a 120px grey placeholder for videos that aren't public yet: hide those.
        onload: e => { if (e.target.naturalWidth <= 120) card.remove(); } }), h("span", { text: seen ? "✓ Watched" : "▶ Watch" })),
      h("span", { class: "t", text: v.t }));
    return card;
  }
  // New members start with a clean slate: no example data.
  function seedSamples() {}

  // ---------- avatar and reports ----------
  const AVATAR = '<svg viewBox="0 0 64 64" role="img" aria-label="Member picture"><rect width="64" height="64" fill="#FFE3CC"/><path d="M12 64c2-12 9-18 20-18s18 6 20 18z" fill="#F07F1A"/><path d="M27 39h10v9H27z" fill="#C98B62"/><circle cx="32" cy="13" r="7" fill="#A4A4AC"/><ellipse cx="32" cy="29" rx="12" ry="13" fill="#C98B62"/><path d="M20 29c0-10 5-15 12-15s12 5 12 15c-3-6-7-9-12-9s-9 3-12 9z" fill="#B9B9C0"/><circle cx="32" cy="24.5" r="1.4" fill="#C0394F"/><circle cx="27.5" cy="29.5" r="1.4" fill="#3A2A22"/><circle cx="36.5" cy="29.5" r="1.4" fill="#3A2A22"/><path d="M28 35q4 3.5 8 0" stroke="#7A3B2A" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="20.3" cy="32" r="1.5" fill="#F5C542"/><circle cx="43.7" cy="32" r="1.5" fill="#F5C542"/></svg>';
  // SAMPLE report until the team fills in real ones from each member's check-in (in the real app these come from Zoho).
  // ---------- monthly check-in: a short survey that makes the member's visual report ----------
  // Feelings are grouped so each group gets its own colour on the report: mood, friends, mind, body.
  const FEELINGS = [["Joyful", "Happier", "More confident", "Less stressed"], ["New friends", "Part of a community", "Less lonely"],
    ["Learned new things", "Sharper memory"], ["More energy", "More flexible", "Stronger", "Better balance", "Sleeping better"]];
  const GOALS = ["Improve my memory", "Improve my dancing skills", "Walk more", "Be more flexible", "Better balance", "Make more friends", "Feel more confident"];
  const monthKey = d => d.slice(0, 7);
  // A check-in opens every 30 days: straight away for a new member, then 30 days after the last one.
  const CHECKIN_DAYS = 30;
  const nextCheckin = () => { const l = (S.checkins || []).slice(-1)[0]; return l ? addDays(l.date, CHECKIN_DAYS) : TODAY; };
  const tenure = () => { const mo = (Date.now() - Date.parse(me().start + "T12:00:00")) / (30.4 * DAY);
    return mo < 1 ? "less than a month" : mo < 3 ? "1–3 months" : mo < 6 ? "3–6 months" : mo < 12 ? "6–12 months" : "over a year"; };
  const SAMPLE_REPORT = {
    id: "sample", title: "My Journey with Zealver Clubs", date: "2026-11-04", tenure: "6–12 months", sample: true,
    feel: [["Joyful", "Happier", "More confident"], ["New friends", "Part of a community"], ["Learned new things", "Sharper memory"], ["More energy", "More flexible"]],
    quote: "I look forward to every class. I have learnt to dance and made such good friends.",
    goals: ["Improve my memory", "Improve my dancing skills"],
  };
  const toReport = c => ({ id: c.id, title: "My Journey with Zealver Clubs", date: c.date, tenure: c.tenure, quote: c.quote, goals: c.goals,
    feel: FEELINGS.map(g => g.filter(f => c.feel.includes(f))) });
  const REPORTS = () => { const mine = (S.checkins || []).slice().reverse().map(toReport); return mine.length ? mine : [SAMPLE_REPORT]; };
  async function sendToTeam(entry) {
    try { const r = await api("feedback", entry); return !!r.ok; } catch (e) { return false; }
  }
  function checkinPanel() {
    const st = { feel: [], goals: [] };
    const multi = (opts, key, max, cls) => { const box = h("div", { class: "chipsel" });
      const draw = () => box.replaceChildren(...opts.map(([o, c]) => h("button", { class: c, "aria-pressed": st[key].includes(o) ? "true" : "false", onclick: () => {
        if (st[key].includes(o)) st[key] = st[key].filter(x => x !== o); else if (st[key].length < max) st[key] = [...st[key], o]; else toast(`Pick up to ${max}`); draw(); } }, (st[key].includes(o) ? "✓ " : "") + o)));
      draw(); return box; };
    const quote = h("textarea", { placeholder: "e.g. I feel more active and I look forward to every class." });
    const other = h("input", { placeholder: "Another goal (optional)" });
    const err = h("p", { class: "err", role: "alert" }), btn = h("button", { class: "btn full" }, "Make my report");
    btn.addEventListener("click", async () => {
      const goals = [...st.goals, other.value.trim().slice(0, 60)].filter(Boolean).slice(0, 3);
      if (!st.feel.length) { err.textContent = "Please tick at least one thing you feel."; return; }
      if (!goals.length) { err.textContent = "Please choose at least one goal."; return; }
      btn.disabled = true; btn.textContent = "Making your report…";
      const c = { id: "ci-" + Date.now(), date: TODAY, tenure: tenure(), feel: st.feel, quote: quote.value.trim().slice(0, 300), goals, rating: st.rating || "", share: st.share || "" };
      earn(() => { S.checkins = [...(S.checkins || []), c]; }, "Check-in done 🎉");
      sendToTeam({ type: "checkin", at: new Date().toISOString(), member: me().name, club: club().name, ...c });
      openSheet("report", toReport(c));
    });
    return [h("h2", { class: "h", text: "Monthly check-in" }),
      h("p", { class: "sub", text: "Five short questions. Your answers make your own Zealver report." }),
      h("div", { class: "field" }, h("span", { text: "1. Since joining Zealver, I am… (tick all that apply)" }), multi(FEELINGS.flatMap((g, i) => g.map(f => [f, "c" + i])), "feel", 20)),
      h("label", { class: "field" }, h("span", { text: "2. In your own words, what has changed for you? (optional)" }), quote),
      h("div", { class: "field" }, h("span", { text: "3. My goals for the next 3 months (up to 3)" }), multi(GOALS.map(g => [g, "c4"]), "goals", 3), other),
      starsField("4. Overall, how are you feeling this month?", st, "rating"),
      choiceField("5. May we share your report (first name and words) on Zealver's social media?", ["Yes", "Ask me first", "No"], st, "share"),
      err, btn];
  }  function reportCard(r) {
    const km = Math.floor(sumSteps() / STEPS_PER_KM);
    return h("div", { class: "rep" },
      h("div", { class: "hd" }, h("span", { class: "logo-wrap" }, h("img", { class: "logo", src: LOGO, alt: "Zealver Clubs" })), h("h3", { text: r.title }), h("span", { class: "dt", text: fmt(r.date, { day: "numeric", month: "long", year: "numeric" }) })),
      h("div", { class: "av", html: AVATAR }),
      h("div", { class: "nm", text: first() }),
      h("div", { class: "bt", text: `${club().name} batch · with Zealver ${r.tenure}` }),
      h("div", { class: "since", text: `Since joining Zealver, ${first()}, you are…` }),
      h("div", { class: "chips" }, r.feel.flatMap((row, i) => row.map(t => h("span", { class: "c" + i, text: "✓ " + t })))),
      r.quote ? h("div", { class: "box quote" }, h("b", { text: "In your words" }), h("i", { text: `“${r.quote}”` })) : null,
      h("div", { class: "box goals" }, h("div", { style: "font-size:19px", text: "Your goals for the next 3 months" }), ...r.goals.map(g => h("div", { text: "★ " + g }))),
      h("div", { class: "since", style: "font-size:16px", text: "Your Zealver in numbers" }),
      h("div", { class: "nums" },
        h("div", {}, h("b", { text: String(classesCame().length) }), h("span", { text: "classes" })),
        h("div", {}, h("b", { text: String((S.moved || []).length) }), h("span", { text: "practice videos done" })),
        h("div", {}, h("b", { text: String(km) }), h("span", { text: "km walked" })),
        h("div", {}, h("b", { text: String(CHALLENGES.filter(finished).length) }), h("span", { text: "challenges finished" }))),
      h("div", { class: "box ft" }, h("div", { text: "Keep dancing, keep smiling! ❤️ Team Zealver Clubs" }), h("span", { text: "zealverclubs.com · +91 91521 58933" })));
  }
  function reportPanel(r) {
    return [r.sample ? h("div", {}, SAMPLE(), h("span", { class: "note", text: " An example report. Your own report comes after your check-in with the Zealver team." })) : null, reportCard(r)];
  }

  // ---------- my class photos and videos (added by the Zealver team; no chat, nothing to moderate) ----------
  function classMedia() {
    if (isTrial()) return h("div", { class: "sec" }, h("div", { class: "lbl", text: "My class photos" }),
      h("div", { class: "card lilac", style: "text-align:center" }, h("div", { style: "font-size:40px", text: "📸" }),
        h("p", { style: "font-size:17px", text: "Photos from your classes will appear here once you join Zealver." })));
    // Only this member's own club photos; captions drop the club name because they are all hers.
    const photos = PHOTOS.length ? PHOTOS.map(p => ({ src: p.src, alt: p.cap || "Class photo", cap: p.cap || "" })) : DATA.photos.filter(p => p.club === me().club).map(p => ({ ...p, cap: p.cap.replace(/^[^:]+:\s*/, "") }));
    if (!photos.length) return h("div", { class: "sec" }, h("div", { class: "lbl", text: "My class photos" }),
      h("div", { class: "card lilac", style: "text-align:center" }, h("div", { style: "font-size:40px", text: "📸" }),
        h("p", { style: "font-size:17px", text: "Photos from your classes will appear here soon." })));
    return h("div", { class: "sec" }, h("div", { class: "lbl", text: "My class photos" }),
      photoRail(photos),
      h("p", { class: "note", text: "The Zealver team adds new photos from your classes." }));
  }

  // ---------- Profile ----------
  function profile() {
    const m = me();
    return h("div", {},
      h("div", { class: "row", style: "margin-top:8px" }, h("div", { class: "avatar", html: AVATAR }),
        h("div", { class: "grow" }, h("h1", { class: "h2", text: m.name }), h("div", { class: "sub", text: `${club().name} club` }))),
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "My membership" }),
        h("div", { class: "card" },
          h("div", { class: "row sp" }, h("strong", { style: "font-size:20px", text: m.type }), h("span", { class: isTrial() ? "chip orange" : "chip green", text: isTrial() ? "● Trial" : "● Active" })),
          isTrial() ? h("dl", { class: "kv", style: "margin:0" },
            h("dt", { text: "Club" }), h("dd", { text: club().name }),
            h("dt", { text: "Booked on" }), h("dd", { text: fmt(m.start, { day: "numeric", month: "short", year: "numeric" }) }),
            h("dt", { text: "Trial class" }), h("dd", { text: fmt(m.trialDate, { day: "numeric", month: "short", year: "numeric" }) }),
            h("dt", { text: "Trial ends" }), h("dd", { text: fmt(m.end, { day: "numeric", month: "short", year: "numeric" }) })) : null,
          isTrial() && !pending().length ? renewButton("Join Zealver") : null,
          isTrial() ? null : h("dl", { class: "kv", style: "margin:0" },
            h("dt", { text: "Club" }), h("dd", { text: club().name }),
            h("dt", { text: "Member since" }), h("dd", { text: fmt(m.since || m.start, { month: "long", year: "numeric" }) }),
            h("dt", { text: "Monthly cycle date" }), h("dd", { text: fmt(m.start, { day: "numeric", month: "short", year: "numeric" }) }),
            h("dt", { text: "Renewal date" }), h("dd", { text: fmt(m.end, { day: "numeric", month: "short", year: "numeric" }) }),
            h("dt", { text: "Classes attended this month" }), h("dd", { text: String(m.attended ?? 0) })),
          h("p", { class: "note", text: "To change anything here, please speak to the Zealver team." }))),
      classMedia(),
      isTrial() ? h("div", { class: "sec" }, h("div", { class: "lbl", text: "My reports" }),
        h("div", { class: "card lilac" }, h("p", { style: "font-size:17px", text: "Members do a short check-in every month and get their own Zealver journey report. It starts when you join." }))) :
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "My reports" }),
        nextCheckin() > TODAY
          ? h("div", { class: "card green" }, h("strong", { text: "✓ Monthly check-in done" }),
              h("p", { class: "sub", style: "font-size:16px", text: `Your next check-in opens on ${fmt(nextCheckin(), { day: "numeric", month: "long" })}.` }),
              h("button", { class: "btn full", disabled: true }, "Start check-in"))
          : h("div", { class: "card orange" }, h("strong", { style: "font-size:19px", text: "Your monthly check-in" }),
              h("p", { style: "font-size:17px", text: "Five short questions about how you're feeling. Your answers make your own Zealver report." }),
              h("button", { class: "btn full", onclick: () => openSheet("checkin") }, "Start check-in")),
        h("div", { class: "list" }, REPORTS().map(r => h("button", { class: "tile", onclick: () => openSheet("report", r) }, h("div", { class: "ico", text: "📄" }),
          h("div", { class: "grow" }, h("div", { class: "t", text: r.title }), h("div", { class: "s", text: fmt(r.date, { day: "numeric", month: "long", year: "numeric" }) + (r.sample ? " · sample" : "") })),
          h("span", { "aria-hidden": "true", style: "color:var(--muted);font-size:22px", text: "›" }))))),
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "Refer a friend" }),
        h("div", { class: "card orange" }, h("strong", { style: "font-size:19px", text: "Recommend Zealver to a friend" }),
          h("p", { style: "font-size:17px", text: "Know someone who would enjoy Zealver? Her first class is free. Choose how you'd like to refer her:" }),
          h("a", { class: "btn full", href: inviteLink(), target: "_blank", rel: "noopener" }, "💬 Send her our details on WhatsApp"),
          h("button", { class: "btn line full", onclick: () => openSheet("refer") }, "📋 Give us her details, we'll contact her"))),
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "Tell us" }),
        h("div", { class: "list" },
          fbTile("💡", "Suggestion box", "Ideas for classes, events or this app", "suggest"))),
      h("div", { class: "sec" }, h("div", { class: "lbl", text: "Follow us" }), h("div", { class: "list" }, FOLLOW.map(followTile))),
      h("div", { class: "sec" }, h("button", { class: "btn line sm", onclick: () => openSheet("reset") }, "Zealver team: set up a different member")),
      h("div", { style: "height:24px" }));
  }
  const fbTile = (e, t, s, k) => h("button", { class: "tile", onclick: () => openSheet(k) }, h("div", { class: "ico", text: e }), h("div", { class: "grow" }, h("div", { class: "t", text: t }), h("div", { class: "s", text: s })), h("span", { "aria-hidden": "true", style: "color:var(--muted);font-size:22px", text: "›" }));

  // ---------- sheets ----------
  function openSheet(k, arg) { sheetK = k; sheetArg = arg; render(); if (k === "steps") $(".sheet input")?.focus(); }
  function closeSheet() { sheetK = null; render(); }
  function sheet() {
    const panel = h("div", { class: "panel", role: "dialog", "aria-modal": "true" }, h("div", { class: "grab" }), h("button", { class: "close", onclick: closeSheet }, "Close"));
    const k = sheetK;
    if (k === "log") panel.append(...logPanel(sheetArg));
    else if (k === "activity") panel.append(activities());
    else if (k === "steps") panel.append(...stepsPanel());
    else if (k === "connect") panel.append(...connectPanel());
    else if (k === "points") panel.append(...pointsPanel());
    else if (k === "refer") panel.append(...referPanel());
    else if (k === "paid") panel.append(...paidPanel(sheetArg));
    else if (k === "plans") panel.append(...plansPanel());
    else if (k === "crew") panel.append(...crewPanel(sheetArg));
    else if (k === "chswitch") { const f = CHALLENGES.find(x => x.id === sheetArg.from), t = CHALLENGES.find(x => x.id === sheetArg.to);
      panel.append(h("h2", { class: "h", text: `Switch to ${t.t}?` }), h("p", { style: "font-size:18px", text: `You'll leave ${f.t} and start ${t.t} from day 1.` }),
        h("button", { class: "btn full", onclick: () => { delete S.ch[f.id]; S.ch[t.id] = { start: TODAY, days: [] }; closeSheet(); toast(`You're in: ${t.t} 💪`); } }, "Yes, switch"),
        h("button", { class: "btn line full", onclick: closeSheet }, "Keep my challenge")); }
    else if (k === "chlimit") panel.append(h("h2", { class: "h", text: "One step at a time 💪" }), h("p", { style: "font-size:18px", text: sheetArg }),
      h("p", { class: "sub", text: "You can do one walking challenge and one wellness challenge at a time." }), h("button", { class: "btn full", onclick: closeSheet }, "Okay"));
    else if (k === "checkin") panel.append(...(nextCheckin() > TODAY ? [h("p", { text: "Your check-in is done for now. The next one opens soon." })] : checkinPanel()));
    else if (k === "report") panel.append(...reportPanel(sheetArg).filter(Boolean));
    else if (k === "video") { const v = sheetArg; if (!S.watched.includes(v.id)) { earn(() => { S.watched.push(v.id); save(); }, "Enjoy the video"); }
      panel.append(h("h2", { class: "h2", text: v.t }), h("iframe", { class: "player" + (v.long ? " wide" : ""), src: `https://www.youtube-nocookie.com/embed/${v.id}?rel=0&playsinline=1`, title: v.t, allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", allowfullscreen: true }),
        h("a", { class: "btn soft full", href: (v.long ? `https://www.youtube.com/watch?v=${v.id}` : `https://youtube.com/shorts/${v.id}`), target: "_blank", rel: "noopener" }, "Open in YouTube")); }
    else if (k === "reset") panel.append(h("h2", { class: "h", text: "Set up a different member?" }), h("p", { text: "This removes the current member from this phone, including their daily log on this phone." }),
      h("button", { class: "btn full", style: "background:var(--red);color:#fff", onclick: () => { try { localStorage.removeItem(KEY); } catch (e) {} S = fresh(); ME = null; CREWS = {}; sheetK = null; render(); } }, "Yes, set up again"),
      h("button", { class: "btn line full", onclick: closeSheet }, "Cancel"));
    else panel.append(...formPanel(k));
    return h("div", { class: "sheet", onclick: e => { if (e.target.classList.contains("sheet")) closeSheet(); } }, panel);
  }
  function logPanel(d) {
    const cur = S.log[d] || {};
    const st = { acts: [...(cur.acts || [])], feel: cur.feel || "" };
    const picks = h("div", { class: "picks" });
    const drawPicks = () => picks.replaceChildren(...ACTIVITIES.map(([k, e, l]) => h("button", { "aria-pressed": st.acts.includes(k) ? "true" : "false", onclick: () => { st.acts = st.acts.includes(k) ? st.acts.filter(x => x !== k) : [...st.acts, k]; drawPicks(); } }, h("span", { style: "font-size:24px", text: e }), l)));
    drawPicks();
    const feel = h("div", { class: "feel" });
    const drawFeel = () => feel.replaceChildren(...[["😴", "Tired"], ["🙂", "Okay"], ["😄", "Great"]].map(([e, t]) => h("button", { "aria-pressed": st.feel === t ? "true" : "false", onclick: () => { st.feel = t; drawFeel(); } }, e, h("span", { text: t }))));
    drawFeel();
    const mins = h("input", { inputmode: "numeric", placeholder: "e.g. 30", value: cur.mins || "" });
    const err = h("p", { class: "err", role: "alert" });
    return [h("h2", { class: "h", text: d === TODAY ? "What did you do today?" : sday(d) }),
      picks,
      h("label", { class: "field" }, h("span", { text: "About how many minutes? (optional)" }), mins),
      h("div", { class: "field" }, h("span", { text: "How do you feel?" }), feel), err,
      h("button", { class: "btn full", onclick: () => {
        if (!st.acts.length) { err.textContent = "Please tap at least one activity."; return; }
        const m = parseInt(String(mins.value).replace(/\D/g, ""), 10);
        earn(() => {
          S.log[d] = { acts: st.acts, mins: m > 0 && m < 600 ? m : "", feel: st.feel };
          if (st.acts.includes("class") && !S.attended.includes(d)) S.attended.push(d);
          closeSheet();
        }, "Saved ✓ Well done!");
      } }, "Save"),
      S.log[d] ? h("button", { class: "btn line full", onclick: () => { delete S.log[d]; closeSheet(); } }, "Delete this day") : null];
  }

  // ---------- feedback ----------
  function starsField(label, st, key) {
    const box = h("div", { class: "stars", role: "group", "aria-label": label });
    const draw = () => box.replaceChildren(...[1, 2, 3, 4, 5].map(n => h("button", { "aria-pressed": n <= (st[key] || 0) ? "true" : "false", "aria-label": `${n} of 5`, onclick: () => { st[key] = n; draw(); } }, n <= (st[key] || 0) ? "⭐" : "☆")));
    draw(); return h("div", { class: "field" }, h("span", { text: label }), box);
  }
  function choiceField(label, opts, st, key) {
    const box = h("div", { class: "seg", style: "flex-wrap:wrap" });
    const draw = () => box.replaceChildren(...opts.map(o => h("button", { "aria-pressed": st[key] === o ? "true" : "false", onclick: () => { st[key] = o; draw(); } }, o)));
    draw(); return h("div", { class: "field" }, h("span", { text: label }), box);
  }
  const ta = ph => h("textarea", { placeholder: ph });
  function formPanel(k) {
    const st = {}, fields = [], texts = {}; let title = "", intro = "";
    const lab = (t, el) => h("label", { class: "field" }, h("span", { text: t }), el);
    if (k === "feedback") { title = "Feedback on the app"; intro = "This is a first version. Tell us honestly what works and what doesn't.";
      fields.push(starsField("How easy is the app to use?", st, "rating"));
      texts.liked = ta("What did you like?"); texts.improve = ta("What was confusing or missing?");
      fields.push(lab("What did you like?", texts.liked), lab("What should we change?", texts.improve), choiceField("Could this replace some WhatsApp messages?", ["Yes", "Partly", "No"], st, "whatsapp")); }
    else if (k === "session") { const p = club().past(); title = "Rate my last class"; intro = `${club().name}${p.length ? " · " + sday(p[p.length - 1]) : ""}`;
      fields.push(starsField("How did you enjoy it?", st, "rating")); }
    else if (k === "survey") { title = "Member survey"; intro = "5 quick questions. Thank you!";
      fields.push(starsField("1. How happy are you with Zealver Clubs?", st, "overall"), choiceField("2. Classes you attend most weeks", ["0", "1", "2", "More"], st, "freq"),
        choiceField("3. Since joining, do you feel more active?", ["Yes, a lot", "A little", "Not yet"], st, "active"), choiceField("4. Would you recommend Zealver to a friend?", ["Yes", "Maybe", "No"], st, "recommend"));
      texts.wish = ta("One thing that would make Zealver better"); fields.push(lab("5. One thing that would make Zealver better", texts.wish)); }
    else if (k === "suggest") { title = "Suggestion box"; intro = "Ideas for classes, songs, events, topics or this app."; texts.idea = ta("Your idea"); fields.push(lab("Your suggestion", texts.idea)); }
    else if (k === "story") { title = "Share my Zealver story"; intro = "How has Zealver made a difference for you? Completely optional.";
      texts.story = ta("Your story, in your own words"); fields.push(lab("Your story", texts.story), choiceField("May we share it with your first name?", ["Yes", "Ask me first", "No, keep it private"], st, "consent")); }
    const status = h("p", { class: "sub", role: "status" });
    const btn = h("button", { class: "btn full" }, "Send");
    btn.addEventListener("click", async () => {
      const vals = { ...st }; for (const [kk, el] of Object.entries(texts)) vals[kk] = el.value.trim().slice(0, 2000);
      if (!Object.values(vals).some(v => v !== "" && v != null)) { status.textContent = "Please answer at least one question."; return; }
      if (k === "story" && vals.story && !vals.consent) { status.textContent = "Please choose whether we may share your story."; return; }
      btn.disabled = true; status.textContent = "Sending…";
      const entry = { type: k, at: new Date().toISOString(), member: me()?.name || "", club: me() ? club().name : "", ...vals };
      let saved = false;
      saved = await sendToTeam(entry);
      S.sent = (S.sent || 0) + 1; save();
      if (saved) { status.textContent = "Thank you! The Zealver team has received it. 🙏 +10 points ⭐"; btn.textContent = "Sent ✓"; return; }
      const lines = [`Zealver app – ${title}`, `Member: ${entry.member} (${entry.club})`, ...Object.entries(vals).filter(([, v]) => v !== "" && v != null).map(([kk, v]) => `${kk}: ${typeof v === "number" ? "⭐".repeat(v) : v}`)];
      status.textContent = "Last step: tap below to send it to the Zealver team on WhatsApp.";
      btn.replaceWith(h("a", { class: "btn full", style: "background:#25D366;color:#fff", href: "https://wa.me/?text=" + encodeURIComponent(lines.join("\n")), target: "_blank", rel: "noopener" }, "Send on WhatsApp"));
    });
    return [h("h2", { class: "h", text: title }), h("p", { class: "sub", text: intro }), ...fields, btn, status];
  }

  // Coming back to the app (for example after paying): fetch the latest from Zoho.
  let lastRefresh = Date.now();
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible" || !S.token || Date.now() - lastRefresh < 20e3) return;
    lastRefresh = Date.now();
    const r = await api("me").catch(() => null);
    if (r && r.ok) { useMember(r); render(); }
  });
  boot();

})();
