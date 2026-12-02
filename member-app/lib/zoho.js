// Talks to Zoho CRM for the member app. Runs on the server only: the keys never reach a member's phone.
// Settings come from environment variables (see README.md). Without them the app runs in demo mode.

const env = process.env;
export const hasZoho = () => !!(env.ZOHO_CLIENT_ID && env.ZOHO_CLIENT_SECRET && env.ZOHO_REFRESH_TOKEN);

let cached = { token: null, until: 0 };

async function accessToken() {
  if (cached.token && Date.now() < cached.until) return cached.token;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: env.ZOHO_CLIENT_ID,
    client_secret: env.ZOHO_CLIENT_SECRET,
    refresh_token: env.ZOHO_REFRESH_TOKEN,
  });
  const r = await fetch(`${env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.in"}/oauth/v2/token`, { method: "POST", body });
  const d = await r.json();
  if (!d.access_token) throw new Error("Zoho sign-in failed: " + (d.error || r.status));
  cached = { token: d.access_token, until: Date.now() + (Number(d.expires_in || 3600) - 120) * 1000 };
  return cached.token;
}

async function call(method, path, body) {
  const base = (env.ZOHO_API_BASE || "https://sandbox.zohoapis.in") + "/crm/v7";
  const r = await fetch(base + path, {
    method,
    headers: { Authorization: "Zoho-oauthtoken " + (await accessToken()), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return { data: [] };
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  if (r.status >= 400) throw new Error(`Zoho ${method} ${path} → ${r.status} ${d.code || ""} ${d.message || ""}`);
  return d;
}

export const zget = path => call("GET", path);
export const zpost = (path, body) => call("POST", path, body);
export const zput = (path, body) => call("PUT", path, body);
export const zdel = path => call("DELETE", path);
export const coql = async q => (await zpost("/coql", { select_query: q })).data || [];

// Values put inside a COQL query: keep only safe characters.
export const q = v => String(v).replace(/[^0-9A-Za-z+ ._@-]/g, "");

// Zoho's own automatic rules (invoice and welcome emails, end dates, session deduction) run only when
// ZOHO_RUN_WORKFLOWS=true — keep it off in the practice copy so no real member gets a test email.
export const runWorkflows = () => process.env.ZOHO_RUN_WORKFLOWS === "true";
export const trig = () => (runWorkflows() ? ["workflow"] : []);
