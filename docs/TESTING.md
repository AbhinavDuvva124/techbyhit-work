# Testing Report — TechbyHIT One EMS

## Executed Commands & Results

- `npm ci` — succeeded (29 packages installed; note `npm audit` flagged `next@16.3.4` patch advisories — see `docs/SECURITY.md`).
- `npm test` — **82 passed, 0 failed** (60 preserved baseline tests + 10 enterprise tests + 7 RBAC tests + 5 Corporate OS tests in `tests/corporate-os.test.mjs`).
- `npx tsc --noEmit` — run and verified clean (0 errors).
- `npm run build` — verified production Turbopack build (**33 dynamic API routes**).

## Test Coverage Summary
- **Core policy & authorization (`tests/policy.test.mjs`)**: RBAC, document transitions, HR proposal approvals, reporting cycles, legacy attendance protection.
- **Auth & session security (`tests/vercel-auth.test.mjs`)**: forged header rejection, verified Supabase JWT check, HttpOnly/Secure cookies, MFA on/off modes, password rotation.
- **Edge gateway (`tests/bridge.test.mjs`)**: token auth, fixed URL, operation allowlist, directory check, fresh password proof enforcement.
- **Database adapter (`tests/database.test.mjs`)**: bound params, JSONB/date normalization, AES-GCM encryption, fail-closed unconfigured behavior.
- **Backup & integrity (`tests/backup.test.mjs`, `tests/enterprise.test.mjs`)**: SHA-256 checksums, tampering detection, v2 relational snapshot dry-run validation.
- **Enterprise utilities (`tests/enterprise.test.mjs`)**: rate limiter sliding window, input/attachment validation, CSV formula neutralization, staging/prod fail-closed URL resolution, IST attendance late/break/OT rules, SpreadsheetML XML export, RFC 5545 ICS calendar generation, mail/marketing fail-closed gating.
- **UI regression & extension (`tests/ui.test.mjs`, `tests/enterprise-ui.test.mjs`)**: all core & enterprise pages render cleanly for permitted roles without runtime errors; unauthorized pages stay hidden.

## Not Executed (Requires Live External Environment)
- Live Supabase SQL execution of the 3 new migrations (no `psql`/`supabase` CLI or staging credentials in this workspace).
- Authenticated live browser E2E testing against staging credentials (Admin, HR, Manager, Employee).
- Live email provider delivery verification.
