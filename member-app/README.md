# Zealver Clubs member app (beta)

The member app from the 29 Nov 2026 prototype, now connected to Zoho CRM. It lives in this folder so it can share the
website's GitHub repo, but it is a **separate Vercel project** with its own address. The website does not use or build it.

```
member-app/
  public/        the app members see (index.html, app.js, data.js = videos/guides/logo, icons, manifest)
  api/           small server functions Vercel runs: login, me, save, feedback
  lib/           Zoho connection and member logic used by api/
  dev-server.mjs run it on a laptop: node dev-server.mjs → http://localhost:4321
```

## How members get in

- **Personal link**: `https://<app address>/#m=<App Code>`. The code is the **App Code** field on the member's Zoho record.
  To switch off a link, change or clear that code in Zoho.
- **Set up in class**: the Zealver team types the member's mobile number on the first screen. It must match **Mobile Number** in Zoho.
  To turn this off and allow personal links only, set `ALLOW_PHONE_LOGIN=false`.

## What comes from Zoho

| App shows | Zoho |
|---|---|
| Name, club | Members: First Name, Type of Membership |
| Active / expired, membership type, start, renewal date, sessions left | Subscription (latest one for the member) |
| Trial pass | Members: **App Trial Class Date** (app opens a week before, closes 6 days after) |
| South Mumbai event dates | Plans: "Once" plans of SoBo named like `9 December – 1980s Hits` |
| Classes attended | Attendance register (Present) |

## What the app saves in Zoho

| Member does | Zoho section |
|---|---|
| Taps "I'm coming" | **Coming To Class** (App_RSVPs), linked to the member and the class |
| Rates a class, suggestion, story, survey, check-in, app feedback | **App Feedback** (Status New / Seen / Done) |
| Steps, activities, minutes, practice video | **App Daily Log** (one per member per day) |
| Joins / progresses in a challenge | **Challenge Entries** |
| Refers a friend | **Leads** (Lead Source External Referral, Referred By Member) |
| Opens the app | Members: **App Last Seen** |

Members: **App Data** keeps her own settings and a phone backup (JSON, do not edit by hand).

## What the team enters (admin view at /admin)

**App Classes** (schedule per club, with class plan, venue/Zoom, practice video, cancelled), **App News**, **App Photos**,
plus members' app links (App Code) and trial dates. Team members sign in with their own PIN from `ADMIN_USERS`.

`scripts/zoho-setup.mjs` creates all these sections and fields (run it once on live Zoho before switching).

The four App fields were added in the **Zealver App Test** sandbox. Add the same four fields to the live Members module
before switching to live Zoho: App Code (single line, unique), App Data (multi-line, large), App Trial Class Date (date), App Last Seen (date/time).

## Settings (environment variables)

| Name | What it is |
|---|---|
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN` | The app's own Zoho key (Self Client in api-console.zoho.in) |
| `ZOHO_ACCOUNTS_URL` | `https://accounts.zoho.in` |
| `ZOHO_API_BASE` | `https://sandbox.zohoapis.in` for testing, `https://www.zohoapis.in` for live |
| `APP_SECRET` | Any long random text. Signs members' sign-in tickets. Changing it signs everyone out. |
| `ALLOW_PHONE_LOGIN` | `true` or `false` |
| `ADMIN_USERS` | Team logins for /admin: `Name:PIN, Name:PIN` (PIN at least 6 digits) |

Without the Zoho settings the app runs in **demo mode** with the six test numbers from the prototype (9000000001 etc.).
Never commit these values; `.env*` files are ignored by git.

## Vercel project

New project → import this repo → **Root Directory: `member-app`**, Framework: **Other**, no build command.
Vercel serves `public/` and turns `api/*.js` into functions. Add the settings above under Environment Variables.

After changing a setting in Vercel, the app needs a new deployment (Vercel → Deployments → ⋯ → Redeploy) before the change takes effect.
