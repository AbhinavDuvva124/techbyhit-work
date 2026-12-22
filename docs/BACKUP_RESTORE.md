# Backup & Disaster Recovery — TechbyHIT One EMS

## Storage Isolation
- **Backup Bucket:** `techbyhit-ems-private-backups` (private, `public = false`, gateway service key only).
- **Attachments Bucket:** `techbyhit-ems-private-files` (separate private bucket; never shared with backups).

## Backup Coverage (Format Version 2)
When `EMS_WORKPLACE_V2=true` and the Edge gateway is configured, `createBackup()` captures:
- `workspace_state` (revision + JSONB payload)
- `workspace_members`, `workspace_invitations` (token hashes excluded), `workspace_audit` (latest 1,000 events)
- Relational snapshot via `public.ems_export_relational_backup()` (people, shifts, attendance sessions/breaks/corrections, projects, milestones, tasks, checklists, comments, time logs, extensions, leave policies/balances/requests, meetings, participants, action items, notifications, bugs, conversations, messages, notes, profiles, recruitment, internships, resignations, document registry, goals, reviews, warnings, recognitions, asset assignments, mail/marketing metadata, attachment metadata).
- Intentionally excludes password hashes, auth secrets, raw invite tokens, and confidential PAN/IFSC fields.

## Integrity & Dry-Run Verification
- Every object is uploaded with SHA-256 `customMetadata.sha256`, then read back and verified before writing a `Completed` row in `workspace_backups`.
- Administrators can run `GET /api/backups?id=<uuid>&verify=1` to obtain a dry-run verification report (revision, format version, employee count, relational table counts).

## Daily Schedule
- Production target: **02:00 IST / 20:30 UTC** (`30 20 * * *` in `vercel.production.example.json`), protected by `CRON_SECRET` (>=32 chars, constant-time compare).
- Staging `vercel.json` remains `{}` (disabled by default).

## Restoration Procedure (Isolated Environment First)
1. Never restore directly over production.
2. Spin up an isolated empty PostgreSQL/Supabase project.
3. Download the latest `Completed` backup and verify SHA-256 checksum via `validateRecoverySnapshot`.
4. Restore core JSONB `workspace_state` + relational records using transactional bulk inserts inside the isolated project.
5. Verify record counts, foreign keys, permissions, RLS policies, and application login before any recovery cutover decision.
