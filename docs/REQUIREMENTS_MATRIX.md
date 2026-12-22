# Requirements Matrix — TechbyHIT One EMS

Status legend:
- **Completed and Verified** — Implemented, wired end-to-end, and verified via automated tests/build.
- **Implemented but Not Fully Tested** — Code/migration/API/UI implemented; requires live Supabase staging DB or external provider credentials for end-to-end execution.
- **Blocked** — Requires external CLI, credentials, repository access, or explicit production approval.

| Requirement Area | Layer Status | Overall Status | Notes |
|---|---|---|---|
| Inspect existing ZIP & preserve architecture | All 4 historical migrations, JSONB state, Edge gateway preserved | Completed and Verified | Baseline 60 tests reproduced |
| Logo black background removal | `public/techbyhit-logo.png` generated & wired across all pages | Completed and Verified | Original colors & proportions intact |
| Security headers (CSP, HSTS, Permissions-Policy) | `next.config.ts` | Completed and Verified | Verified in production build |
| Staging/Production fail-closed isolation | `lib/supabase-config.ts`, `vercel.json`, `vercel.production.example.json` | Completed and Verified | Covered by unit tests |
| Auth, rate limiting, orphan session cleanup | `app/api/auth/route.ts`, `app/api/security/route.ts`, `lib/rate-limit.ts` | Completed and Verified | MFA toggle `EMS_REQUIRE_MFA` preserved |
| Existing approvals (official docs & HR changes) | `lib/workspace-policy.ts`, `public/app.js` | Completed and Verified | Preserved & regression-tested |
| Attendance sessions & breaks (V2) | Existing migration + API + UI | Completed and Verified | SQL test script preserved |
| Shifts, corrections, late/early/OT, CSV & XLS exports | Migration + `lib/attendance-rules.ts` + `/api/attendance` + UI | Implemented but Not Fully Tested | Rules/exports unit-tested; live DB apply pending |
| Advanced projects, milestones, 5-stage tasks, logs | Migration + `/api/projects` + UI | Implemented but Not Fully Tested | Pending live Supabase staging apply |
| Advanced leave policies, balances, overlap guard | Migration + atomic RPC + `/api/leave` + UI | Implemented but Not Fully Tested | Pending live Supabase staging apply |
| Meetings, RSVP, MoM, calendar grid, `.ics` export | Migration + `lib/ics.ts` + `/api/meetings` + UI | Implemented but Not Fully Tested | ICS generator unit-tested |
| Persistent private notifications & preferences | Migration + `/api/notifications` + UI | Implemented but Not Fully Tested | Cross-device RLS enforced |
| Bug tracker (9-stage workflow, list/Kanban) | Migration + `/api/bugs` + UI | Implemented but Not Fully Tested | Pending live Supabase staging apply |
| Internal messaging (participant-only RLS) | Migration + `/api/messages` + UI | Implemented but Not Fully Tested | NO admin bypass in RLS |
| Personal notepad (private default, sharing, .md) | Migration + `/api/notes` + UI | Implemented but Not Fully Tested | Owner + explicit share only |
| Extended & confidential employee profiles | Migration + `/api/profiles` | Implemented but Not Fully Tested | Confidential table isolated from directory |
| Recruitment & internships pipeline | Migration + `/api/recruitment` + UI | Implemented but Not Fully Tested | Admin-only offer approval |
| Offboarding & clearance checklist | Migration + `/api/offboarding` + UI | Implemented but Not Fully Tested | Non-destructive archival workflow |
| Official docs registry & minimal QR verify | Migration + `/api/documents/verify` | Implemented but Not Fully Tested | Returns minimal metadata only |
| Performance, KPIs, reviews, warnings, appeals | Migration + `/api/performance` + UI | Implemented but Not Fully Tested | Human review only; no auto deductions |
| Corporate mail sender | Migration + `lib/email-service.ts` + `/api/mail` + UI | Blocked (Live Provider) | Fails closed until authorized provider creds |
| Email marketing (consent/suppression) | Migration + `/api/marketing` + UI | Blocked (Live Provider) | Bulk send strictly disabled in staging |
| Private file attachments (`techbyhit-ems-private-files`) | Migration + Edge gateway + `/api/files` + UI | Implemented but Not Fully Tested | Separate from backup bucket |
| Relational backups v2 & integrity validator | `lib/backup.ts` + Edge gateway + `/api/backups` | Completed and Verified | Dry-run validator tested; live restore pending |
| Automated unit/policy/security/UI tests | `tests/*.test.mjs` | Completed and Verified | 70/70 tests passing |
| Authenticated live browser tests (Admin/HR/Mgr/Emp) | Requires live staging Auth creds & applied DB migrations | Blocked | Unauthenticated visual check runnable locally |
| Private GitHub push & PR | `gh` CLI & GitHub auth not present in environment | Blocked | Source ready for branch `feature/complete-ems-upgrade` |
| Vercel staging deployment | `vercel` CLI & project auth not present | Blocked | Build verified locally |
| Production cutover (`work.techbyhit.com`) | Explicit approval required | Pending | Untouched per safety rules |
