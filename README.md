# TechbyHIT One EMS

Internal Employee Management System for **TechbyHIT Private Limited** (`https://techbyhit.com`).

- **Intended Production Domain:** `https://work.techbyhit.com` (do not cut over until explicit production approval)
- **Staging URL:** `https://techbyhit-ems-staging.vercel.app`
- **Repository:** Private GitHub (`https://github.com/AbhinavDuvva124/techbyhitone`)
- **Stack:** Next.js 16, React 19, TypeScript, Vanilla JS workspace shell, Supabase PostgreSQL + Auth + Storage + Edge Functions, Vercel

## Quick Start

```bash
npm ci
cp .env.example .env.local   # Fill staging-only values securely; never commit .env*
npm test
npx tsc --noEmit
npm run build
npm run dev
```

## Architecture Highlights

- **Preserved JSONB Core:** `workspace_state` (revision-locked, advisory lock `723483092`), `workspace_members`, `workspace_audit`, `workspace_invitations`, `workspace_backups`, `workspace_snapshots`.
- **Additive Relational Modules:** Attendance sessions/breaks, shifts, corrections, projects/milestones/tasks, leave policies/balances/atomic approval ledger, meetings/ICS calendar, persistent private notifications, bug tracker, participant-only internal messaging, private personal notepad, extended/confidential employee profiles, recruitment/internships, offboarding, document registry + minimal-disclosure QR verification, performance/goals/warnings/appeals, corporate mail sender (provider-gated), email marketing (consent/suppression-gated), private attachments bucket (`techbyhit-ems-private-files`).
- **Restricted Edge Gateway:** `supabase/functions/techbyhit-ems-backend/index.ts` validates the SHA-256 digest of `EMS_BRIDGE_TOKEN` and exposes an explicit operation allowlist only.
- **Environment Isolation:** `lib/supabase-config.ts` fails closed on staging URL mismatch and requires explicit `EMS_ENVIRONMENT=production` + `EMS_PRODUCTION_CONFIRMED=true` for production.

## Verification

```bash
npm test          # Node unit, policy, security, gateway, attendance, backup & UI tests
npx tsc --noEmit  # Strict TypeScript checking
npm run build     # Next.js production build
```

## Documentation Index

- [Requirements Matrix](docs/REQUIREMENTS_MATRIX.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database & Migrations](docs/DATABASE.md)
- [Security Audit & Controls](docs/SECURITY.md)
- [Authentication & MFA](docs/AUTHENTICATION.md)
- [Role Permissions](docs/ROLE_PERMISSIONS.md)
- [Edge Gateway](docs/EDGE_GATEWAY.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Backup & Disaster Recovery](docs/BACKUP_RESTORE.md)
- [Testing Report](docs/TESTING.md)
- [User Guide](docs/USER_GUIDE.md)
- [Admin Guide](docs/ADMIN_GUIDE.md)
- [Changelog](CHANGELOG.md)
- [Staging Checkpoint](STAGING-CHECKPOINT.md)
