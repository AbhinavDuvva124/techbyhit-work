# Restricted Edge Gateway — TechbyHIT One EMS

Source: `supabase/functions/techbyhit-ems-backend/index.ts`

## Security Properties
- Authenticates `x-ems-backend-token` (64-char hex) against `TOKEN_HASH` (SHA-256 hex digest) in constant time **before** reading the request body or making any backend request.
- Rejects non-POST methods (405), payloads >4 MiB (413), invalid JSON (400), and unlisted operations (400).
- Never exposes `SUPABASE_SECRET_KEYS` / `SUPABASE_SERVICE_ROLE_KEY` to Vercel or browsers.
- Never accepts caller-supplied URLs or arbitrary SQL.

## Operation Allowlist
1. `health` — checks `workspace_state` id=1 readability without returning employee data.
2. `db_batch` — forwards max 10 parameterized operations to `public.ems_batch` fixed SQL allowlist.
3. `create_user` — provisions Auth account ONLY for an active directory employee or owner email; strips metadata.
4. `password_link` — generates magiclink token hash ONLY for active directory employee or owner email.
5. `complete_initial_member` — invokes atomic `public.ems_complete_initial_member`.
6. `password_rotated` — requires verified session + fresh same-user password proof (`amr.method='password'` within 120s) or AAL2.
7. `backup_put` / `backup_get` — fixed private bucket `techbyhit-ems-private-backups`, strict regex path, SHA-256 verification.
8. `backup_relational` — calls `public.ems_export_relational_backup()` for full v2 backup coverage.
9. `storage_sign_upload` / `storage_sign_download` / `storage_remove` — fixed private bucket `techbyhit-ems-private-files`, strict module path validation, short-lived signed URLs (30–900s).

## Deployment Note
Replace the `TOKEN_HASH` literal placeholder with the lowercase SHA-256 hex digest of the environment's `EMS_BRIDGE_TOKEN` during Edge Function deployment. Never commit raw tokens or live digests.
