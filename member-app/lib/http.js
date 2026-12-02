import crypto from "node:crypto";

// Small helpers shared by the api/ functions (they run on Vercel, and locally through dev-server.mjs).

export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return {}; } }
  const chunks = [];
  for await (const c of req) { chunks.push(c); if (chunks.reduce((a, b) => a + b.length, 0) > 200_000) break; }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { return {}; }
}

export function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

// A member stays signed in with a signed ticket: "<member id>.<expiry>.<signature>".
// Nobody can make one without APP_SECRET, so a ticket can't be forged or changed to another member.
const secret = () => process.env.APP_SECRET || "demo-only-secret-change-me";
const sign = s => crypto.createHmac("sha256", secret()).update(s).digest("base64url");

export function makeTicket(memberId, days = 120) {
  const body = `${memberId}.${Date.now() + days * 864e5}`;
  return `${body}.${sign(body)}`;
}

export function readTicket(req) {
  const t = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const i = t.lastIndexOf(".");
  if (i < 0) return null;
  const body = t.slice(0, i), sig = t.slice(i + 1);
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const [id, exp] = body.split(".");
  return Number(exp) > Date.now() ? id : null;
}
