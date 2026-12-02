// Creates the member app's sections (modules) and fields in Zoho CRM. Safe to re-run: it skips what already exists.
// Usage:  ENV_FILE=/path/to/settings.env node scripts/zoho-setup.mjs
// The settings file holds the ZOHO_* values; ZOHO_API_BASE decides sandbox (sandbox.zohoapis.in) or live (www.zohoapis.in).
import fs from "node:fs";

const env = Object.fromEntries(fs.readFileSync(process.env.ENV_FILE, "utf8").split("\n")
  .filter(l => l.includes("=") && !l.startsWith("#")).map(l => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
const BASE = env.ZOHO_API_BASE + "/crm/v8";

const tok = (await (await fetch(env.ZOHO_ACCOUNTS_URL + "/oauth/v2/token", { method: "POST", body: new URLSearchParams({
  grant_type: "refresh_token", client_id: env.ZOHO_CLIENT_ID, client_secret: env.ZOHO_CLIENT_SECRET, refresh_token: env.ZOHO_REFRESH_TOKEN }) })).json()).access_token;
const call = async (method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { Authorization: "Zoho-oauthtoken " + tok, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); try { return t ? JSON.parse(t) : {}; } catch { return { raw: t }; }
};

const pl = (...v) => v.map(x => ({ display_value: x, actual_value: x }));
const CLUBS = ["All clubs", "Andheri Classique Club", "Online", "SoBo"];
const ACTS = ["Class", "Walk", "Practice video", "Stretching / yoga", "Strength", "Other"];
const CHALLENGES = ["Getting started with walking", "Dance every day", "5,000 steps a day", "100 km challenge", "Steady on your feet", "Colourful plate"];
const text = (l, n = 255, unique = false) => ({ field_label: l, data_type: "text", length: n, ...(unique ? { unique: { casesensitive: false } } : {}) });
const area = (l, large = false) => ({ field_label: l, data_type: "textarea", textarea: { type: large ? "large" : "small" } });
const date = l => ({ field_label: l, data_type: "date" });
const num = l => ({ field_label: l, data_type: "integer", length: 9 });
const dec = l => ({ field_label: l, data_type: "double", length: 9, decimal_place: 1 });
const url = l => ({ field_label: l, data_type: "website" });
const pick = (l, ...v) => ({ field_label: l, data_type: "picklist", pick_list_values: pl(...v) });
const multi = (l, ...v) => ({ field_label: l, data_type: "multiselectpicklist", pick_list_values: pl(...v) });
const look = (l, m, related) => ({ field_label: l, data_type: "lookup", lookup: { module: { api_name: m }, display_label: related || l + " records" } });
const yes = l => ({ field_label: l, data_type: "boolean" });

const MODULES = [
  ["App_Classes", "App Classes", "App Class", [look("Club", "Membership_Type", "App Classes"), date("Class Date"), text("Start Time", 20), text("End Time", 20),
    text("Venue"), url("Zoom Link"), text("Instructor"), text("Health Talk"), text("Dance Theme"), text("Activity"), text("What to Bring"),
    pick("Class Status", "Scheduled", "Cancelled"), url("Practice Video"), area("Class Notes")]],
  ["App_RSVPs", "Coming To Class", "Coming Reply", [look("Member", "Members", "Coming To Class"), look("Class", "App_Classes", "Who Is Coming"), date("Class Date"),
    pick("Reply", "Coming", "Not coming"), text("Reply Key", 120, true)]],
  ["App_Feedback", "App Feedback", "App Feedback", [look("Member", "Members", "App Feedback"),
    pick("Feedback Type", "Class rating", "Suggestion", "Story", "App feedback", "Survey", "Check-in"), look("Class", "App_Classes", "Class Ratings"),
    date("Class Date"), num("Rating"), area("Message", true), pick("OK to Share", "Yes", "No"), pick("Feedback Status", "New", "Seen", "Done"), area("Details", true)]],
  ["App_Daily_Log", "App Daily Log", "App Daily Log", [look("Member", "Members", "App Daily Log"), date("Log Date"), num("Steps"), multi("Activities", ...ACTS),
    num("Active Minutes"), yes("Practice Video Done"), text("Log Key", 120, true)]],
  ["App_Challenge_Entries", "Challenge Entries", "Challenge Entry", [look("Member", "Members", "Challenge Entries"), pick("Challenge", ...CHALLENGES), text("Challenge ID", 40),
    date("Start Date"), dec("Progress"), dec("Goal"), pick("Entry Status", "In progress", "Finished", "Left"), text("Entry Key", 120, true)]],
  ["App_News", "App News", "App News", [area("Message"), multi("Clubs", ...CLUBS), date("Show From"), date("Show Until"), text("Emoji", 10)]],
  ["App_Payments", "App Payments", "App Payment", [look("Member", "Members", "App Payments"), look("Plan", "Plans_Module", "App Payments"),
    pick("Payment Kind", "Renewal", "New member", "Event"), dec("Amount"), date("Start Date"), url("Payment Link"), text("Razorpay Link ID", 60),
    pick("Payment Status", "Pending", "Paid", "Cancelled"), date("Paid On"), pick("Payment Mode", "Razorpay", "UPI", "Cash", "Cheque", "Other"),
    text("Payment Reference", 120), look("Subscription Created", "Subscription", "App Payments"), text("Requested By", 60),
    { field_label: "Member Says Paid", data_type: "datetime" }, text("Member Payment Note", 120),
    pick("Team Check", "To check", "Received", "Not received"), text("Plan IDs", 255), text("Subscription IDs", 255)]],
  ["App_Reports", "App Reports", "App Report", [pick("Report Type", "Weekly payments", "Renewals due", "Attendance reminder", "GST"), text("Report Key", 60, true),
    date("Period From"), date("Period To"), dec("Total Amount"), num("Row Count"), area("Summary", true), area("Report CSV", true)]],
  ["App_Photos", "App Photos", "App Photo", [multi("Clubs", ...CLUBS), url("Photo Link"), text("Caption"), date("Photo Date")]],
];

const profiles = (await call("GET", "/settings/profiles")).profiles.map(p => ({ id: p.id }));
const existing = new Set((await call("GET", "/settings/modules")).modules.map(m => m.api_name));

async function addFields(module, fields) {
  const have = new Set(((await call("GET", `/settings/fields?module=${module}`)).fields || []).map(f => f.field_label));
  const todo = fields.filter(f => !have.has(f.field_label));
  for (let i = 0; i < todo.length; i += 5) {
    const r = await call("POST", `/settings/fields?module=${module}`, { fields: todo.slice(i, i + 5) });
    (r.fields || []).forEach((res, j) => { if (res.status !== "success") console.log("  ", module, todo[i + j].field_label, "→", JSON.stringify(res)); });
  }
  console.log(`${module}: ${fields.length - todo.length} fields existed, ${todo.length} tried`);
}

for (const [api, plural, singular, fields] of MODULES) {
  if (!existing.has(api)) {
    const r = await call("POST", "/settings/modules", { modules: [{ plural_label: plural, singular_label: singular, api_name: api, profiles }] });
    console.log(api, "module:", r.modules?.[0]?.message || JSON.stringify(r));
  }
  await addFields(api, fields);
}
await addFields("HR", [text("Staff Role", 60), { field_label: "Staff Left", data_type: "boolean" }]);
await addFields("Leads", [look("Referred By Member", "Members", "Referrals")]);
await addFields("Members", [text("App Code", 20, true), area("App Data", true), date("App Trial Class Date"), { field_label: "App Last Seen", data_type: "datetime" }]);
