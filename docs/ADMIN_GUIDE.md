# Administrator Guide — TechbyHIT One EMS

- **Access & Invitations:** Manage active employee accounts in **Settings → Role access** and prepare expiring, email-bound activation links under **Account invitations**.
- **Approvals:** Review HR-submitted official documents (`Letters & certificates`) and employee profile change proposals (`Employees → Employee profile change approvals`) atomically.
- **Backups:** Trigger manual snapshots under **Backups → Backup now**, review history, download verified JSON archives, and check integrity via `/api/backups?id=<uuid>&verify=1`.
- **Database Status:** Check live database connectivity and backup checksum health at `/database-admin.html`. Manage secrets strictly in Vercel/Supabase dashboards.
- **Security Controls:** Monitor `EMS_REQUIRE_MFA`, password rotation, and review `ems_security_events`. Never share raw `EMS_BRIDGE_TOKEN` or `SUPABASE_SECRET_KEY`.
- **Mail & Marketing:** External delivery remains blocked until authorized provider credentials (SPF/DKIM/DMARC verified) are configured and `EMS_MAIL_TEST_MODE=false` in production.
- **Production Readiness:** Confirm staging acceptance, apply pending additive migrations, review `next@16.3.4` upgrade recommendation, verify backups, and obtain explicit cutover approval before switching `work.techbyhit.com`.
