# Hostinger Web App Hosting Deployment Guide — TechbyHIT One EMS

Target production domain: **`https://work.techbyhit.com`**
Runtime: **Node.js 22.x** · Framework: **Next.js 16** (App Router + API routes)

> **Isolation Rule:** Never deploy production with staging credentials (`fbjbieargezrbcndqgym`). Do **not** replay historical baseline migrations against production (`ongybldunyyosgjlpqar`), and do **not** switch DNS until staging acceptance, backup restore testing, and explicit production approval are complete.

---

## 1. Archive to Upload
Upload **`TechbyHIT-One-EMS-Hostinger.zip`** directly in Hostinger hPanel (all files are placed at the ZIP root — no extra wrapper folder, no `node_modules/`, no `.next/`, no `.env*` secrets, no private data dumps).

Alternatively, connect Hostinger to the **private** GitHub repository `AbhinavDuvva124/techbyhitone` and select the reviewed release branch (`main` after PR #1 is approved and merged).

## 2. Hostinger hPanel Setup (`work.techbyhit.com`)
1. Go to **Websites → Create site / Add website → Web App (Node.js)**.
2. Choose domain / subdomain: **`work.techbyhit.com`**.
3. Choose **Upload ZIP** (`TechbyHIT-One-EMS-Hostinger.zip`) or **GitHub**.
4. Confirm auto-detected build settings:
   - **Node.js version:** `22.x`
   - **Install command:** `npm ci`
   - **Build command:** `npm run build`
   - **Start command:** `npm start`

## 3. Required Environment Variables (Hostinger Panel Only — Never Commit!)
Add these under **Web App → Environment variables** (use placeholders below; enter real values directly inside hPanel):

```dotenv
# Explicit production opt-in (required — app fails closed otherwise)
EMS_ENVIRONMENT=production
EMS_PRODUCTION_CONFIRMED=true

# Canonical HTTPS origin (REQUIRED behind Hostinger reverse proxy for CSRF checks & emailed links)
EMS_PUBLIC_BASE_URL=https://work.techbyhit.com

# Production Supabase project (NOT staging fbjbieargezrbcndqgym!)
EMS_SUPABASE_URL=https://<your-production-project-ref>.supabase.co
EMS_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<production-key>

# Dedicated restricted Edge gateway token (64-char lowercase hex; SHA-256 stored in Edge Function)
EMS_BRIDGE_TOKEN=<64-hex-chars>

# Workspace owner & attendance mapping (preserve production TBH-EMP-003)
WORKSPACE_OWNER_EMAIL=<owner-email>
EMS_OWNER_ATTENDANCE_ID=TBH-EMP-003

# Optional temporary initial password grant JSON (SHA-256 hashes only — NEVER plaintext passwords!)
EMS_INITIAL_PASSWORDS={}

# Security & feature toggles
EMS_REQUIRE_MFA=true
EMS_WORKPLACE_V2=true

# Private Supabase Storage buckets (must have public = false)
EMS_BACKUP_BUCKET=techbyhit-ems-private-backups
EMS_ATTACHMENTS_BUCKET=techbyhit-ems-private-files

# Cron backup endpoint secret (32+ random chars)
CRON_SECRET=<random-secret-at-least-32-chars>

# Email sender guard (keep "none" until SMTP/provider SPF, DKIM, DMARC are verified)
EMS_MAIL_PROVIDER=none
EMS_MAIL_TEST_MODE=false
EMS_MARKETING_ENABLED=false
EMS_MAIL_ALLOWED_SENDERS=hr@techbyhit.com
```

> **Note:** Never place `SUPABASE_SECRET_KEY` / `service_role` in browser/public env vars (`NEXT_PUBLIC_*`). Keep privileged server credentials inside the restricted Supabase Edge gateway (`techbyhit-ems-backend`).

## 4. DNS & SSL for `work.techbyhit.com`
1. In your DNS manager (for `techbyhit.com`), point the **`work`** subdomain to the exact **A / CNAME** target shown in Hostinger's **Domains → DNS** instructions for the Web App.
2. Enable **SSL (HTTPS)** in Hostinger hPanel and turn on **Force HTTPS** (required for `__Host-tbh-access` and `__Host-tbh-refresh` `Secure; HttpOnly; SameSite=Lax` cookies).
3. Wait for DNS + SSL certificate verification before switching live employee traffic.

## 5. Daily Backup Cron Job (`02:00 IST / 20:30 UTC`)
Hostinger does not run `vercel.json` crons. Add a Hostinger **Cron Job** (hPanel → **Advanced → Cron Jobs**):
- **Schedule:** `30 20 * * *` (20:30 UTC = 02:00 IST daily)
- **Command:**
  ```bash
  curl -fsS -H "Authorization: Bearer <YOUR_CRON_SECRET>" https://work.techbyhit.com/api/cron/backups
  ```
  (Store the secret securely; never commit it to Git.)

## 6. Supabase Production Checklist (Before Cutover Approval)
1. Confirm **full verified backup** of production DB (`ongybldunyyosgjlpqar`) and complete an **isolated restore test**.
2. Review and apply **only pending additive migrations** (never replay historical baselines; review `20261222193000`–`20261222203000` against production schema first).
3. Redeploy Edge Function `techbyhit-ems-backend` with the production `EMS_BRIDGE_TOKEN` SHA-256 digest and confirm `techbyhit-ems-private-backups` and `techbyhit-ems-private-files` are both private (`public = false`).
4. Add `https://work.techbyhit.com/login.html?reset=1` to **Supabase Auth → URL Configuration → Redirect URLs** and set Site URL to `https://work.techbyhit.com`.
5. Enable **Leaked Password Protection** in **Supabase Auth → Password Security** and configure custom SMTP (SPF, DKIM, DMARC) before enabling self-service reset emails.

## 7. Pre-Launch Verification Checklist
- [ ] Upgrade `next` from `16.3.4` to `>=16.3.8` (re-run `npm test && npx tsc --noEmit && npm run build`)
- [ ] Confirm `GET https://work.techbyhit.com/api/auth` returns `{"ready":true,"environment":"production"}`
- [ ] Confirm `login.html` does **not** display the staging banner
- [ ] Confirm login, logout, password change, forgot-password, and `Sign out all devices` work over HTTPS (no `403 Cross-origin` errors behind Hostinger proxy)
- [ ] Confirm all roles (`Admin`, `HR`, `Manager`, `Employee`) and unauthorized API calls (`401`/`403`) enforce server & RLS isolation
- [ ] Confirm cron backup executes cleanly and writes a verified object to `techbyhit-ems-private-backups`
- [ ] Keep Vercel rollback candidate untouched until `work.techbyhit.com` passes live smoke checks
