# Security Audit & Controls — TechbyHIT One EMS

## Key Controls Implemented

- **Authentication:** Supabase Auth email/password validated server-side via `/user` before inspecting JWT claims. HttpOnly, Secure, SameSite=Lax `__Host-` cookies. Attacker-controlled headers are ignored.
- **Authorization & RLS:** Every table has Row Level Security enabled. Enterprise routes forward the caller's verified JWT so Postgres enforces permissions independently of the UI.
- **Participant & Owner Privacy:** `ems_messages`/`ems_conversations` strictly restrict access to conversation members (no automatic Admin bypass). `ems_notes` strictly restrict access to owner or explicitly shared emails.
- **HTTP Security Headers:** `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `X-Robots-Tag: noindex, nofollow`.
- **Rate Limiting:** Sliding-window rate limiter (`lib/rate-limit.ts`) on login, initial password completion, activation, security endpoints, document verification, and authenticated API routes.
- **Input Validation & Output Encoding:** Strict UUID, ISO date, email, enum, URL, filename, MIME, and byte-limit checks (`lib/validation.ts`). All dynamic UI rendering escapes values via `esc()`. CSV/Excel exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, tab, CR).
- **Gateway Security:** Constant-time SHA-256 verification of `EMS_BRIDGE_TOKEN`, strict operation allowlist, no arbitrary SQL or URL proxy.
- **File Security:** Dedicated private bucket (`techbyhit-ems-private-files`), dangerous executable/HTML/SVG extensions rejected, max 10 MiB, short-lived signed URLs after RLS ownership check.

## Known Dependency Advisory

`npm audit` on baseline `package-lock.json` flagged `next@16.3.4` advisories (including `GHSA-vcvr-r3jv-pc5j` regarding `next/og ImageResponse`, which this app does not use). Upgrading `next` to `>=16.3.8` is recommended before production cutover after regression verification.

## Operational Note

In-memory rate limiting protects single instances and burst traffic. For distributed multi-instance production protection, enable Vercel Firewall / WAF rate limiting rules on `/api/auth` and `/api/documents/verify`.
