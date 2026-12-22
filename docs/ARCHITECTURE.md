# Architecture — TechbyHIT One EMS

TechbyHIT One uses a hybrid **protected JSONB core + additive relational enterprise schema** architecture designed for internal TechbyHIT Private Limited operations without migrating or risking historical production records.

## Layers

1. **Presentation Layer (`public/`):**
   - Branded static HTML entry points: `login.html`, `security.html`, `workspace.html`, `database-admin.html`.
   - Core workspace shell (`public/app.js`, `public/style.css`) preserved for zero regression.
   - Enterprise modules extension (`public/ems-enterprise.js`, `public/ems-enterprise.css`) adding Attendance Ops, Meetings & Calendar, Persistent Notifications, Bug Tracker, Messaging, Notepad, Recruitment & Internships, Performance, Offboarding, Mail Sender, Email Marketing, and Private Files.
2. **Application & API Layer (`app/api/`):**
   - Next.js 16 App Router dynamic route handlers (all `force-dynamic`, `no-store`).
   - Authentication verified via Supabase Auth `/user` endpoint using `HttpOnly; Secure; SameSite=Lax` cookies (`__Host-tbh-access`, `__Host-tbh-refresh`).
   - Every mutation verifies same-origin, strict JSON content-type, bounded payload size, rate limits, schema validation, and server-side role permissions.
3. **Database & RLS Layer (`supabase/migrations/`):**
   - Core workspace tables accessed strictly server-side via `public.ems_batch` allowlist.
   - Enterprise relational tables accessed using the caller's verified JWT via PostgREST (`lib/supabase-rpc.ts`) so PostgreSQL Row Level Security and `ems_private.actor()` enforce authorization directly in the database.
4. **Restricted Edge Gateway (`supabase/functions/techbyhit-ems-backend/`):**
   - Holds the dedicated Supabase server key internally.
   - Validates SHA-256 digest of `EMS_BRIDGE_TOKEN` in constant time.
   - Restricts operations to an explicit allowlist (`health`, `db_batch`, `create_user`, `password_link`, `complete_initial_member`, `password_rotated`, `backup_put`, `backup_get`, `backup_relational`, `storage_sign_upload`, `storage_sign_download`, `storage_remove`).
5. **Private Storage:**
   - `techbyhit-ems-private-backups` — dedicated private backup bucket (gateway only).
   - `techbyhit-ems-private-files` — dedicated private attachments bucket (signed URLs, 10 MB cap, MIME allowlist).
