import { send } from "../lib/http.js";
import { hasZoho } from "../lib/zoho.js";
import { runDailyReports } from "../lib/reports.js";

// Runs once a day (see vercel.json): attendance reminder, Monday's weekly payment and renewal reports,
// and the GST report on the 1st. Each is saved in Zoho "App Reports"; a Zoho rule emails it to info@zealverclubs.com.
export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  const ok = secret ? req.headers.authorization === `Bearer ${secret}` : /vercel-cron/i.test(String(req.headers["user-agent"] || ""));
  if (!ok) return send(res, 401, { error: "Not allowed" });
  if (!hasZoho()) return send(res, 200, { ok: true, skipped: "no Zoho" });
  try { send(res, 200, { ok: true, done: await runDailyReports() }); }
  catch (e) { console.error(e); send(res, 500, { error: e.message }); }
}
