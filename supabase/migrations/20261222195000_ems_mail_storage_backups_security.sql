-- TechbyHIT One EMS: Mail Sender, Marketing, Private File Storage, Security Audit & Full Backup RPC
begin;

-- ============================================================================
-- 1. CORPORATE MAIL SENDER (Server-Side Provider Gated)
-- ============================================================================
create table if not exists public.ems_mail_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 120),
  subject text not null check (length(trim(subject)) between 1 and 240),
  body_text text not null,
  category text not null default 'General',
  created_by text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_mail_messages (
  id uuid primary key default gen_random_uuid(),
  sender_address text not null check (sender_address ~ '^[^@\s]+@techbyhit\.com$'),
  to_addresses text[] not null check (cardinality(to_addresses) between 1 and 50),
  cc_addresses text[] not null default array[]::text[],
  bcc_addresses text[] not null default array[]::text[],
  subject text not null check (length(trim(subject)) between 1 and 240),
  body_text text not null,
  status text not null default 'Draft' check (status in ('Draft','Scheduled','Queued','Sent','Failed','Blocked')),
  scheduled_for timestamptz,
  provider_message_id text,
  error_reason text,
  retry_count integer not null default 0 check (retry_count between 0 and 5),
  created_by text not null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.ems_mail_templates enable row level security;
alter table public.ems_mail_messages enable row level security;
revoke all on public.ems_mail_templates, public.ems_mail_messages from public, anon, authenticated;
grant select, insert, update on public.ems_mail_templates, public.ems_mail_messages to authenticated, service_role;

create policy ems_mail_tpl_rw on public.ems_mail_templates for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_mail_msg_rw on public.ems_mail_messages for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));

-- ============================================================================
-- 2. EMAIL MARKETING (Consent, Suppressions, Approval Workflow, No Bulk Auto-Send)
-- ============================================================================
create table if not exists public.ems_marketing_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 120),
  description text not null default '',
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_marketing_contacts (
  id uuid primary key default gen_random_uuid(),
  list_id uuid references public.ems_marketing_lists(id) on delete set null,
  email text not null check (email = lower(trim(email))),
  full_name text not null default '',
  segment text not null default 'General',
  consented boolean not null default false,
  consent_source text not null default '',
  consented_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (email)
);

create table if not exists public.ems_marketing_suppressions (
  email text primary key check (email = lower(trim(email))),
  reason text not null check (reason in ('unsubscribe','bounce','complaint','manual')),
  created_at timestamptz not null default now()
);

create table if not exists public.ems_marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  list_id uuid references public.ems_marketing_lists(id) on delete set null,
  sender_address text not null check (sender_address ~ '^[^@\s]+@techbyhit\.com$'),
  subject text not null check (length(trim(subject)) between 1 and 240),
  body_text text not null,
  status text not null default 'Draft' check (status in ('Draft','Pending Approval','Approved','Scheduled','Sent','Paused','Rejected')),
  scheduled_for timestamptz,
  approved_by text,
  approved_at timestamptz,
  recipient_count integer not null default 0 check (recipient_count >= 0),
  delivered_count integer not null default 0 check (delivered_count >= 0),
  bounce_count integer not null default 0 check (bounce_count >= 0),
  created_by text not null,
  created_at timestamptz not null default now()
);

alter table public.ems_marketing_lists enable row level security;
alter table public.ems_marketing_contacts enable row level security;
alter table public.ems_marketing_suppressions enable row level security;
alter table public.ems_marketing_campaigns enable row level security;
revoke all on public.ems_marketing_lists, public.ems_marketing_contacts, public.ems_marketing_suppressions, public.ems_marketing_campaigns from public, anon, authenticated;
grant select, insert, update, delete on public.ems_marketing_lists, public.ems_marketing_contacts, public.ems_marketing_suppressions, public.ems_marketing_campaigns to authenticated, service_role;

create policy ems_mkt_lists_rw on public.ems_marketing_lists for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_mkt_contacts_rw on public.ems_marketing_contacts for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_mkt_supp_rw on public.ems_marketing_suppressions for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_mkt_camp_rw on public.ems_marketing_campaigns for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));

-- ============================================================================
-- 3. PRIVATE FILE ATTACHMENTS (Dedicated Bucket — Separate From Backups!)
-- ============================================================================
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'techbyhit-ems-private-files',
  'techbyhit-ems-private-files',
  false,
  10485760,
  array[
    'application/pdf','image/png','image/jpeg','image/webp','text/plain','text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do nothing;

create table if not exists public.ems_attachments (
  id uuid primary key default gen_random_uuid(),
  module text not null check (module in ('bugs','tasks','projects','leave','meetings','messages','notes','profiles','recruitment','documents','expenses','mail')),
  record_id text not null,
  storage_path text not null unique,
  file_name text not null check (length(trim(file_name)) between 1 and 200),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by_email text not null,
  scan_status text not null default 'Pending' check (scan_status in ('Pending','Clean','Quarantined','Skipped')),
  created_at timestamptz not null default now()
);
create index if not exists ems_att_mod_rec_idx on public.ems_attachments(module, record_id);

alter table public.ems_attachments enable row level security;
revoke all on public.ems_attachments from public, anon, authenticated;
grant select, insert, delete on public.ems_attachments to authenticated, service_role;

create policy ems_files_read on public.ems_attachments for select to authenticated using (
  uploaded_by_email = (select a.email from ems_private.actor() a limit 1)
  or (module not in ('notes','messages') and ems_private.has_role(array['Admin','HR']))
);
create policy ems_files_insert on public.ems_attachments for insert to authenticated with check (
  uploaded_by_email = (select a.email from ems_private.actor() a limit 1)
);
create policy ems_files_delete on public.ems_attachments for delete to authenticated using (
  uploaded_by_email = (select a.email from ems_private.actor() a limit 1) or (module not in ('notes','messages') and ems_private.has_role(array['Admin']))
);

-- ============================================================================
-- 4. SECURITY EVENTS & LOGIN AUDIT
-- ============================================================================
create table if not exists public.ems_security_events (
  id uuid primary key default gen_random_uuid(),
  actor_email text not null,
  event_type text not null check (length(event_type) between 2 and 80),
  severity text not null default 'info' check (severity in ('info','warning','critical')),
  ip_address text not null default 'unknown',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ems_sec_events_time_idx on public.ems_security_events(created_at desc);

alter table public.ems_security_events enable row level security;
revoke all on public.ems_security_events from public, anon, authenticated;
grant select on public.ems_security_events to authenticated;
grant select, insert on public.ems_security_events to service_role;
create policy ems_sec_admin_read on public.ems_security_events for select to authenticated using (ems_private.has_role(array['Admin']));

-- ============================================================================
-- 5. FULL-COVERAGE RELATIONAL BACKUP EXPORT RPC (service_role ONLY)
-- Excludes password hashes, auth secrets, raw invite tokens & confidential PAN/IFSC.
-- ============================================================================
create or replace function public.ems_export_relational_backup() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'exportedAt', pg_catalog.now(),
    'people', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_people t), '[]'::jsonb),
    'shifts', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_shifts t), '[]'::jsonb),
    'employeeShifts', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_employee_shifts t), '[]'::jsonb),
    'attendanceSessions', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attendance_sessions t), '[]'::jsonb),
    'attendanceBreaks', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attendance_breaks t), '[]'::jsonb),
    'attendanceCorrections', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attendance_corrections t), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_projects t), '[]'::jsonb),
    'projectMembers', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_project_members t), '[]'::jsonb),
    'projectMilestones', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_project_milestones t), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_tasks t), '[]'::jsonb),
    'taskChecklists', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_checklists t), '[]'::jsonb),
    'taskComments', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_comments t), '[]'::jsonb),
    'taskTimeLogs', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_time_logs t), '[]'::jsonb),
    'taskExtensions', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_extensions t), '[]'::jsonb),
    'leavePolicies', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_leave_policies t), '[]'::jsonb),
    'leaveBalances', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_leave_balances t), '[]'::jsonb),
    'leaveRequests', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_leave_requests t), '[]'::jsonb),
    'meetings', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_meetings t), '[]'::jsonb),
    'meetingParticipants', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_meeting_participants t), '[]'::jsonb),
    'meetingActionItems', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_meeting_action_items t), '[]'::jsonb),
    'notifications', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_notifications t), '[]'::jsonb),
    'bugs', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_bugs t), '[]'::jsonb),
    'bugComments', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_bug_comments t), '[]'::jsonb),
    'bugHistory', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_bug_history t), '[]'::jsonb),
    'conversations', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_conversations t), '[]'::jsonb),
    'conversationMembers', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_conversation_members t), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_messages t), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_notes t), '[]'::jsonb),
    'employeeProfiles', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_employee_profiles t), '[]'::jsonb),
    'jobOpenings', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_job_openings t), '[]'::jsonb),
    'candidates', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_candidates t), '[]'::jsonb),
    'interviews', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_interviews t), '[]'::jsonb),
    'internships', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_internships t), '[]'::jsonb),
    'resignations', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_resignations t), '[]'::jsonb),
    'documentRegistry', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_document_registry t), '[]'::jsonb),
    'goals', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_goals t), '[]'::jsonb),
    'performanceReviews', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_performance_reviews t), '[]'::jsonb),
    'warnings', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_warnings t), '[]'::jsonb),
    'recognitions', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_recognitions t), '[]'::jsonb),
    'assetAssignments', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_asset_assignments t), '[]'::jsonb),
    'mailMessages', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_mail_messages t), '[]'::jsonb),
    'marketingCampaigns', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_marketing_campaigns t), '[]'::jsonb),
    'attachmentsMetadata', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attachments t), '[]'::jsonb)
  );
end $$;
revoke all on function public.ems_export_relational_backup() from public, anon, authenticated;
grant execute on function public.ems_export_relational_backup() to service_role;

commit;
