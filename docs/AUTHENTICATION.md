# Authentication & MFA — TechbyHIT One EMS

- Standalone branded email-and-password authentication via Supabase Auth (`public/login.html`, `app/api/auth/route.ts`).
- Session cookies: `__Host-tbh-access` (up to 1h) and `__Host-tbh-refresh` (7d), set with `Secure; HttpOnly; SameSite=Lax`. No tokens are returned in JSON responses.
- Denied logins, refreshes, and activations revoke the newly issued token via `/logout?scope=local` to avoid orphan sessions.
- Initial password grants (`EMS_INITIAL_PASSWORDS`) store SHA-256 hashes + expiration only; mandatory change to a unique 12+ character password is enforced.
- Password rotation checks `app_metadata.ems_password_rotation_v1 === true`.
- **MFA (`EMS_REQUIRE_MFA`):** Currently paused (`false`) per staging configuration while preserving all verified authenticator factors. Setting `EMS_REQUIRE_MFA=true` and redeploying enforces TOTP AAL2 across API routes, `/api/security`, and `ems_private.actor()` when `ems_private.settings.require_mfa = true`.
- Password changes require current password verification and a fresh same-user password proof (≤120s old) before calling `password_rotated`.
- Global sign-out (`action: "signout-all"`) revokes all active refresh sessions.
