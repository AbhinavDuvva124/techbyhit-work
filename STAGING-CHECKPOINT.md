# TechbyHIT One — staging upgrade checkpoint

**Scope:** Complete enterprise EMS implementation checkpoint (local verified build; not approved for production). No changes to the existing production project/database, domain, employee accounts, or records.

## Upgrade Update (2026-12-22)
- Added 3 versioned additive relational SQL migrations (`20261222193000_*`, `20261222194000_*`, `20261222195000_*`) preserving all 4 historical migrations unmodified.
- Added shared libraries (`lib/rate-limit.ts`, `lib/validation.ts`, `lib/supabase-rpc.ts`, `lib/attendance-rules.ts`, `lib/ics.ts`, `lib/email-service.ts`), explicit environment isolation (`lib/supabase-config.ts`), and relational v2 backups (`lib/backup.ts`).
- Implemented 14 enterprise API routes and upgraded `/api/attendance` and `/api/backups`, plus security headers in `next.config.ts` and transparent brand logo (`public/techbyhit-logo.png`).
- Integrated enterprise frontend modules (`public/ems-enterprise.css`, `public/ems-enterprise.js`).
- Verified locally: **70/70 tests passing**, `npx tsc --noEmit` **0 errors**, `npm run build` **SUCCESS**.
- Full requirements, security, deployment, and restoration docs added under `docs/` and `CHANGELOG.md`.
- Pending external actions: applying new SQL migrations to staging Supabase, live authenticated browser E2E testing, private GitHub push/PR (`gh` CLI not present), Vercel staging deploy (`vercel` CLI not present), `next@16.3.4` advisory patch upgrade, and explicit production cutover approval for `work.techbyhit.com`.

## Environment
- Existing production Supabase project remains untouched. A separately authorised empty Supabase project was initialized for staging only.
- Vercel staging project: techbyhit-ems-staging; HTTPS: https://techbyhit-ems-staging.vercel.app.
- Staging source fails closed for any other Supabase URL. Staging-only server bridge credential is held in Vercel; the deployed Edge function checks its SHA-256 digest. No project secrets in this archive.
- Existing login, visual branding and modules were retained. Login specifically labels staging.
- The test DB contains an empty workspace, one private backup bucket, zero employee rows and zero authentication users. The owner is configured but not provisioned as an Auth user. No live credentials or real employee records were cloned.
- Original database schema migrations are recovered from the deployed database. The production scheduled-snapshot migration is omitted from staging; scheduled jobs are disabled here.

## Phase 1 audit
The live app uses Next.js/TypeScript and a protected JSONB workspace record with a revision number and a server-only fixed SQL allowlist. Existing storage: workspace_state, workspace_members, workspace_audit, workspace_invitations, workspace_backups, workspace_snapshots. Current authorization is verified Supabase Auth plus an active role/member/employee match. Existing UI has role-specific dashboard/quick actions, basic task board, basic leave approvals, attendance, directories and hierarchy, onboarding, documents, letters, invitations, digital IDs, announcements, existing backups/audit, employee profile tabs and security settings. Existing data is not migrated or overwritten.

| Module | Audit status | Required upgrade |
|---|---|---|
| Dashboard | Basic role-scoped metrics and quick actions | Relational task/leave/meeting/bug/message stats and management reports |
| Tasks and projects | Existing three-status project board | Assignees, workflows, reviews, submissions, subtasks, attachments, views, recurrence |
| Attendance | Legacy single daily record | First slice added: sessions and breaks, locked server actions, IST time, scoped history/export |
| Leave | Basic request/approval lists | Configurable policy, balances, multi-stage approvals, overlap prevention |
| Meetings / Calendar | Holiday calendar only | Meetings, RSVP, reminders, notes, attendance verification and ICS |
| Notifications | State-derived feed with local read markers | Persistent private event records and delivery preferences |
| Bugs, messages, notes | Not implemented | New normalized workflows, private file and conversation permissions |
| Employee profiles | Existing directory, profile/detail tabs, document access | Permitted self-service updates, secure payroll, security and session management |
| Performance | Not implemented | Warnings, appeals and review; no salary penalties or account disabling |
| Recruitment / Internships | Onboarding exists; no end-to-end candidate pipeline | Recruitment and internship workflows |
| Mail sender / Marketing | Not implemented | Approved server-side provider, consent/suppression, delivery records and limits |
| Administration | Existing roles, audit and workspace snapshots | Special permissions, relational restore/backup, exports, security verification |

## Implemented attendance
- Additive, versioned staging migration: ems_people (synchronized directory projection), ems_attendance_sessions and ems_attendance_breaks. All three have RLS; directory is server-only.
- Authenticated employee-scoped read and command RPCs. Private definer functions check confirmed, active account/member and role. Manager scope is direct reports only; HR/Admin can read attendance; employee can read own. No authenticated direct writes.
- Transactional serialization by employee, one open session and break enforced by unique indexes, check-in/out and breaks recorded with database clock timestamps. Audit events persisted in the same transaction.
- Personal and team scoped cards, Office/Remote, live net working time (including partial IST-day boundaries), 7/31/92-day history selection, CSV export, and legacy history separate. All existing attendance remains unchanged.
- Existing legacy punch endpoint rejects new writes when this staging flag is enabled. Existing generic save cannot mutate attendance.
- Admin attendance mapping is intentionally unset in the empty test project. Production owner-to-CTO relationship remains untouched. Set an explicit employee link when provisioning the staging user.

## Verification
- Node application suite: 60 passed, 0 failed (58 existing + 2 added).
- TypeScript type check passed; two staged Vercel builds succeeded; current deployment dpl_H2mpnH6NGZmboyvLucsuyPBbRDtA is READY.
- SQL test script (supabase/tests/attendance.sql) ran against staging with rollback: multiple sessions, duplicate check-ins and breaks, checkout during break, direct write denied, employee/manager/HR/admin visibility, unlinked admin and inactive member denied, anonymous denied. All test users, sessions and audit actions rolled back.
- Live Vercel readiness endpoint returned 200 with ready=true; anonymous workspace/attendance routes returned 401. Browser observed branded staging login.
- Local responsive Chromium test could not run because the executable behind the system wrapper was unavailable. The existing responsive CSS remains in place; actual tablet/mobile and logged-in role browser tests are still required.
- Supabase security linter: seven informational no-policy notices on intentionally backend-only tables and two warnings on Supabase-provided event-trigger function rls_auto_enable. No direct read grants to anon/authenticated on private tables; event-trigger function returns event_trigger, not a normal application RPC. Review linter notices before production.

## Pending before completing Phase 2
1. Finish attendance correction approvals, shifts, holidays/weekends, overtime/late/early rules, daily summaries/calendar and PDF/XLSX. Test concurrent requests and real Auth-based browser sessions for all roles. Add report pagination for large datasets and complete private relational backup/restore coverage; current workspace backups do not include relational session tables.
2. Advanced task management and review workflow; then configurable leave policies/balances and approval workflow; complete role dashboard metrics.
3. Execute the remaining phases in order: meetings/notifications; bugs/messaging/notepad; profile/security/performance; compliant corporate mail/marketing; full security, responsive, persistence and staging acceptance.
4. Do not configure or switch work.techbyhit.com until full staging acceptance and production cutover approval. Keep MFA policy consistent across API/RLS when re-enabled; staging currently uses password-only mode as previously requested.
5. Email sending requires authorised provider and sender, private server-side credentials, consent/suppression controls, and test mode. No email campaign or production user invitation sent.

## Reproduce
- npm ci; npm test; npx tsc --noEmit; npm run build.
- Apply versioned SQL migrations only to the intended empty staging database. Do not replay historical baseline migrations on the already-migrated production DB. Seed an empty workspace state and staging owner settings separately, create a private backup bucket and configure staging Auth.
- Generate a new bridge token and set only its hash in the deployed staging Edge function; configure EMS_BRIDGE_TOKEN, EMS_SUPABASE_URL, EMS_SUPABASE_PUBLISHABLE_KEY, WORKSPACE_OWNER_EMAIL, EMS_WORKPLACE_V2=true and EMS_REQUIRE_MFA=false in staging Vercel. The archived Edge source contains a digest placeholder; never substitute production credentials.
- No app secret values are included. Test SQL relies on an empty staging database and must never run against production.
