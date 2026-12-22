# Deployment Guide — TechbyHIT One EMS

## Staging (`https://techbyhit-ems-staging.vercel.app`)
1. Confirm `EMS_ENVIRONMENT=staging` (default). Do NOT set `EMS_PRODUCTION_CONFIRMED=true`.
2. Ensure staging Supabase project `fbjbieargezrbcndqgym` is initialized and empty of real employee records.
3. Apply pending additive migrations **in order**:
   - `20261222193000_ems_core_enterprise_platform.sql`
   - `20261222194000_ems_hr_talent_docs_finance.sql`
   - `20261222195000_ems_mail_storage_backups_security.sql`
4. Verify private buckets exist: `techbyhit-ems-private-backups` and `techbyhit-ems-private-files` (`public = false`).
5. Deploy updated Edge gateway (`techbyhit-ems-backend`) with SHA-256 digest of the **staging** `EMS_BRIDGE_TOKEN`.
6. Keep `vercel.json` as `{}` on staging so scheduled cron jobs remain disabled.
7. Set Vercel staging env vars (see `.env.example`), keeping `EMS_MAIL_TEST_MODE=true` and `EMS_MARKETING_ENABLED=false`.
8. Deploy to Vercel project `techbyhit-ems-staging`, verify `/api/auth` returns `200 { ready: true }`, and run authenticated browser tests.

## Production (`https://work.techbyhit.com`) — APPROVAL REQUIRED
**Do NOT execute until explicit written cutover approval is granted.**
1. Take and verify an independent backup of the production Supabase database and existing storage objects.
2. Do NOT replay historical baseline migrations (already applied on production).
3. Apply only reviewed pending additive migrations after staging acceptance.
4. Set `EMS_ENVIRONMENT=production`, `EMS_PRODUCTION_CONFIRMED=true`, production `EMS_SUPABASE_URL`, production `EMS_BRIDGE_TOKEN`, `EMS_OWNER_ATTENDANCE_ID=TBH-EMP-003`, `EMS_REQUIRE_MFA=true` (when authorized), and `CRON_SECRET`.
5. Copy `vercel.production.example.json` to `vercel.json` only on the production release branch (`30 20 * * *` = 02:00 IST / 20:30 UTC daily backup). Verify cron precision matches the active Vercel plan.
6. Upgrade `next` (`>=16.3.8`) and re-run full regression tests before production cutover.
7. Configure custom domain `work.techbyhit.com` only after smoke checks pass.
