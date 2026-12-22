# Changelog — TechbyHIT One EMS

## [2.0.0-staging] — 2026-12-22

### Added (Corporate OS Master Data & Business Operations — 2026-12-22)
- Additive migration `20261222201500_ems_corporate_os_master_data_and_ops.sql` applied cleanly to staging (`fbjbieargezrbcndqgym`):
  - Corrected HR Manager spelling to **`Althaf`** (`TBH26HR252`, `althaf@techbyhit.com`).
  - Added `ems_employee_master_directory` with all 8 authoritative leadership profiles (`TBH26CEO247`–`TBH26MKT254`, Sesha Reddy updated to General Manager, zero fabricated personal data).
  - Expanded `ems_email_aliases` to 23 directory entries (7 verified, 1 pending [`finance@techbyhit.com`], 15 proposed).
  - Expanded `ems_departments` to 33 departments/subdepartments across 4 categories (vacant heads left NULL).
  - Expanded `ems_approval_policies` to all 24 default workflows and added `ems_default_channels` (18 Connect channels).
  - Added Corporate OS tables: `ems_budgets`, `ems_vendors`, `ems_invoices`, `ems_financial_ledger`, `ems_crm_leads`, `ems_products`, `ems_product_features`, `ems_releases`, `ems_support_tickets` (all RLS-protected).
- 4 new API routes: `/api/finance` (SoD-enforced), `/api/crm`, `/api/product` (CTO gate for major releases), `/api/support` (SLA tracking).
- New UI module `public/ems-corporate-os.js` (Master Org Chart, Finance Ops, Sales & CRM, Product & Releases, Customer Support).
- Added `tests/corporate-os.test.mjs` and `docs/EMPLOYEE_DIRECTORY.md`.

### Added (Access Control & Corporate Operations Extension)
- Additive migration `20261222200000_ems_rbac_access_control_corporate_ops.sql` adding 14 roles, 22 granular permissions, 8 scopes, explicit deny overrides, temporary access grants, 24 departments across 3 executive categories, official email aliases (`finance@techbyhit.com` marked `pending`), 13 protected record types, centralized recycle bin & deletion requests, 12 configurable multi-level approval policies + atomic `ems_decide_approval_step` RPC, access requests, document classifications/ACLs, and append-only immutable `ems_access_audit_logs`.
- Typed policy engine (`lib/rbac.ts`) implementing deny-by-default evaluation, explicit-deny-wins precedence, expiry checks, System Admin isolation, confidentiality guards, separation of duties (`checkSeparationOfDuties`), and approval chain resolution.
- 6 governance API routes: `/api/access-control`, `/api/departments`, `/api/approvals`, `/api/recycle-bin`, `/api/access-requests`, `/api/email-permissions`.
- Governance UI modules (`public/ems-rbac.css`, `public/ems-rbac.js`): interactive permission matrix, organizational hierarchy & 3 department categories, approval center, recycle bin, and official email alias directory.
- Automated RBAC & UI test suite (`tests/rbac.test.mjs`).

### Added
- Transparent PNG brand logo (`public/techbyhit-logo.png`) removing black background across login, security, database admin, workspace, ID cards, and printable documents while preserving original brand colors and proportions.
- Explicit environment isolation in `lib/supabase-config.ts` (`staging` fail-closed default vs explicit `EMS_ENVIRONMENT=production` + `EMS_PRODUCTION_CONFIRMED=true`).
- Sliding-window rate limiter (`lib/rate-limit.ts`) protecting `/api/auth`, `/api/security`, `/api/documents/verify`, and enterprise API routes.
- Strict validation & sanitization library (`lib/validation.ts`), CSV formula-injection neutralization, safe attachment extension/MIME/size checks.
- Shared authenticated PostgREST/RPC helper (`lib/supabase-rpc.ts`) executing queries under the caller's verified JWT so PostgreSQL RLS applies.
- IST attendance rules engine (`lib/attendance-rules.ts`) with grace periods, late arrival, early departure, break deduction, overtime, CSV, and Excel SpreadsheetML exports.
- RFC 5545 `.ics` calendar export utility (`lib/ics.ts`).
- Fail-closed corporate mail and marketing provider abstraction (`lib/email-service.ts`).
- Three additive, versioned, backward-compatible SQL migrations:
  - `20261222193000_ems_core_enterprise_platform.sql` (shifts, corrections, projects/tasks, leave policies/balances/atomic approval RPC, meetings/calendar, persistent notifications, bug tracker, participant-only messaging, private notepad).
  - `20261222194000_ems_hr_talent_docs_finance.sql` (extended & confidential profiles, recruitment/internships, offboarding, document registry + minimal-disclosure QR verify RPC, performance/goals/warnings/appeals, asset history, compensation adjustments).
  - `20261222195000_ems_mail_storage_backups_security.sql` (mail sender, marketing consent/suppressions, private attachments bucket `techbyhit-ems-private-files`, security events, full-coverage relational backup export RPC `ems_export_relational_backup`).
- 14 enterprise API routes under `app/api/` covering all modules plus upgraded `/api/attendance` and `/api/backups` (v2 relational snapshots + dry-run recovery validator).
- Enterprise UI extension (`public/ems-enterprise.css`, `public/ems-enterprise.js`) integrated seamlessly into `public/workspace.html`.
- `vercel.production.example.json` configuring daily `02:00 IST` (`30 20 * * *` UTC) backup cron while keeping staging `vercel.json` disabled.
- Automated tests: `tests/enterprise.test.mjs` and `tests/enterprise-ui.test.mjs`.
- Complete documentation suite under `docs/`.

### Security
- Added CSP, HSTS, `Permissions-Policy`, and `X-XSS-Protection: 0` headers in `next.config.ts`.
- Prevented PostgreSQL RLS policy recursion via `security definer` helper functions inside `ems_private`.
- Fixed orphan session revocation on denied logins/refreshes/activations in `app/api/auth/route.ts`.
- Fixed invalid JSON returning 500 instead of 400 in `app/api/invitations/route.ts` and `app/api/security/route.ts`.
- Validated UUID parameters in `/api/backups` download/verify endpoints.
- Escaped remaining dynamic attributes and sanitized filenames in `public/app.js`.
- Replaced dead Supabase secret key form in `public/app.js` with honest Vercel env var guidance.
- Documented `next@16.3.4` advisories from `npm audit` (patch recommended prior to production cutover).

### Preserved
- All 4 historical SQL migrations unmodified.
- All existing working modules, JSONB workspace schema, revision concurrency lock, approval workflows, and legacy attendance compatibility.
- Production owner attendance link default (`TBH-EMP-003`) while allowing explicit `EMS_OWNER_ATTENDANCE_ID` override for staging.
