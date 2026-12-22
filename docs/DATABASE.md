# Database & Migrations — TechbyHIT One EMS

## Historical Migrations (DO NOT MODIFY OR REPLAY ON PRODUCTION)

1. `20261221174652_prepare_techbyhit_ems_server_only_schema.sql` — Core tables (`workspace_state`, `workspace_members`, `workspace_audit`, `workspace_invitations`, `workspace_backups`, `workspace_snapshots`).
2. `20261221181206_ems_guard_revoked_member_writes.sql` — Fixed allowlist RPC `public.ems_batch(jsonb)` with advisory lock `723483092`.
3. `20261221212645_restricted_initial_password_member_activation.sql` — Atomic RPC `public.ems_complete_initial_member`.
4. `20261222173000_workplace_attendance.sql` — `ems_private.settings`, `ems_people` (auto-synced projection trigger), `ems_attendance_sessions`, `ems_attendance_breaks`, `ems_private.actor()`, `ems_attendance_command`, `ems_attendance_read`.

## New Additive Migrations (Pending Review & Apply to Staging First)

5. `20261222193000_ems_core_enterprise_platform.sql`
   - Helper functions preventing RLS recursion: `ems_private.has_role`, `ems_private.actor_employee_id`, `ems_private.is_manager_of`, `ems_private.can_access_meeting`, `ems_private.is_conversation_member`, `ems_private.is_conversation_creator`, `ems_private.is_note_owner`, `ems_private.is_note_shared_with_me`.
   - Attendance: `ems_shifts`, `ems_employee_shifts`, `ems_attendance_corrections`, atomic RPC `public.ems_review_attendance_correction`.
   - Projects & Tasks: `ems_projects`, `ems_project_members`, `ems_project_milestones`, `ems_tasks`, `ems_task_checklists`, `ems_task_comments`, `ems_task_time_logs`, `ems_task_extensions`, `ems_task_activity`.
   - Leave: `ems_leave_policies`, `ems_leave_balances`, `ems_leave_requests`, `ems_leave_balance_ledger`, atomic RPC `public.ems_decide_leave_request`.
   - Meetings: `ems_meetings`, `ems_meeting_participants`, `ems_meeting_action_items`.
   - Notifications: `ems_notifications`, `ems_notification_preferences`.
   - Bugs: `ems_bugs`, `ems_bug_comments`, `ems_bug_history`.
   - Messaging (participant-only RLS): `ems_conversations`, `ems_conversation_members`, `ems_messages`, `ems_message_reactions`.
   - Notepad (private default): `ems_notes`, `ems_note_shares`.
6. `20261222194000_ems_hr_talent_docs_finance.sql`
   - Profiles: `ems_employee_profiles` (public-safe extended fields), `ems_employee_confidential` (strictly isolated banking/ID metadata — Admin + self only).
   - Recruitment & Internships: `ems_job_openings`, `ems_candidates`, `ems_interviews`, `ems_internships`, `ems_intern_progress_logs`.
   - Offboarding: `ems_resignations`, `ems_offboarding_clearances`.
   - Documents: `ems_document_registry`, `public.ems_verify_document_qr(text)` (service_role only, minimal disclosure).
   - Performance: `ems_goals`, `ems_performance_reviews`, `ems_warnings`, `ems_recognitions`.
   - Assets & Compensation: `ems_asset_assignments`, `ems_compensation_adjustments`.
7. `20261222195000_ems_mail_storage_backups_security.sql`
   - Mail: `ems_mail_templates`, `ems_mail_messages`.
   - Marketing: `ems_marketing_lists`, `ems_marketing_contacts`, `ems_marketing_suppressions`, `ems_marketing_campaigns`.
   - Storage: private bucket `techbyhit-ems-private-files` (10 MB cap, MIME allowlist), `ems_attachments`.
   - Security: `ems_security_events`.
   - Backups: `public.ems_export_relational_backup()` (service_role only).
8. `20261222200000_ems_rbac_access_control_corporate_ops.sql`
   - Dynamic RBAC: `ems_roles` (14), `ems_permissions` (22), `ems_role_permissions`, `ems_employee_roles`, `ems_employee_permission_overrides` (explicit deny wins), `ems_temporary_access_grants`.
   - Departments & Org: `ems_departments` (24 across 3 categories), `ems_department_memberships`, `ems_reporting_relationships`.
   - Deletion & Recycle Bin: `ems_protected_record_types` (13), `ems_deletion_requests`, `ems_recycle_bin`.
   - Approval Engine: `ems_approval_policies` (12 default workflows), `ems_approval_requests`, `ems_approval_steps`, atomic RPC `public.ems_decide_approval_step`.
   - Requests, Email & Docs: `ems_access_requests`, `ems_email_aliases` (`finance@techbyhit.com` pending), `ems_email_delegations`, `ems_document_permissions`.
   - Immutable Audit: `ems_access_audit_logs` (protected by `ems_access_audit_immutable` trigger blocking UPDATE/DELETE).
