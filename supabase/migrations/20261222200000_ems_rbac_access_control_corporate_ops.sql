-- TechbyHIT One EMS: Organizational Hierarchy, Granular Access Control, Departments,
-- Multi-Level Approval Engine, Recycle Bin, Access Requests, Connect Permissions & Audit Integrity.
-- Additive, versioned, backward-compatible. Never modifies existing records or historical migrations.
begin;

-- ============================================================================
-- 1. ROLES & PERMISSIONS (22 Actions x 8 Scopes x Deny-by-Default)
-- ============================================================================
create table if not exists public.ems_roles (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null unique,
  category text not null check (category in ('system','executive','management','team','staff')),
  is_system_role boolean not null default false,
  rank_order integer not null default 100,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.ems_permissions (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null,
  group_name text not null default 'core' check (group_name in ('core','workflow','data','admin','communication','email','document')),
  description text not null default ''
);

create table if not exists public.ems_role_permissions (
  role_code text not null references public.ems_roles(code) on delete cascade,
  module text not null check (length(trim(module)) between 2 and 60),
  permission_code text not null references public.ems_permissions(code) on delete cascade,
  scope text not null default 'none' check (scope in ('none','own','assigned','team','department','assigned_departments','reporting_hierarchy','company')),
  effect text not null default 'allow' check (effect in ('allow','deny')),
  updated_at timestamptz not null default now(),
  primary key (role_code, module, permission_code)
);

create table if not exists public.ems_employee_roles (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  role_code text not null references public.ems_roles(code) on delete restrict,
  is_primary boolean not null default false,
  assigned_by text not null,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (employee_id, role_code)
);

-- Explicit deny overrides ALWAYS beat role grants and allow overrides.
create table if not exists public.ems_employee_permission_overrides (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  module text not null,
  permission_code text not null references public.ems_permissions(code) on delete cascade,
  scope text not null default 'own' check (scope in ('none','own','assigned','team','department','assigned_departments','reporting_hierarchy','company')),
  effect text not null check (effect in ('allow','deny')),
  department_codes text[] not null default array[]::text[],
  reason text not null check (length(trim(reason)) between 3 and 500),
  granted_by text not null,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists ems_emp_perm_ovr_idx on public.ems_employee_permission_overrides(employee_id, module, active);

-- ============================================================================
-- 2. DEPARTMENTS, LEADERSHIP STRUCTURE & REPORTING RELATIONSHIPS
-- ============================================================================
create table if not exists public.ems_departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,50}$'),
  name text not null unique,
  category text not null check (category in ('Technical Operations','Business Operations','HR, Finance & Administration')),
  executive_oversight text not null, -- CTO | COO | CEO/COO
  head_employee_id text references public.ems_people(employee_id) on delete set null,
  official_alias text,
  alias_verified boolean not null default false,
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_department_memberships (
  department_id uuid not null references public.ems_departments(id) on delete cascade,
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  is_head boolean not null default false,
  is_primary boolean not null default false,
  assigned_by text not null,
  created_at timestamptz not null default now(),
  primary key (department_id, employee_id)
);

create table if not exists public.ems_reporting_relationships (
  employee_id text primary key references public.ems_people(employee_id) on delete restrict,
  manager_employee_id text not null references public.ems_people(employee_id) on delete restrict,
  relationship_type text not null default 'direct' check (relationship_type in ('direct','dotted','acting')),
  effective_from date not null default current_date,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  check (employee_id <> manager_employee_id)
);

-- ============================================================================
-- 3. CONTROLLED DELETION, PROTECTED RECORD TYPES & CENTRALIZED RECYCLE BIN
-- ============================================================================
create table if not exists public.ems_protected_record_types (
  record_type text primary key,
  label text not null,
  retention_days integer not null default 2555 check (retention_days >= 30),
  allow_permanent_delete boolean not null default false,
  alternative_workflow text not null
);

create table if not exists public.ems_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  record_type text not null,
  record_id text not null,
  record_name text not null,
  department_code text,
  requested_by text not null,
  reason text not null check (length(trim(reason)) between 5 and 2000),
  is_sensitive boolean not null default false,
  status text not null default 'Pending Manager' check (status in ('Pending Manager','Pending Admin','Approved','Rejected','Cancelled')),
  manager_reviewed_by text,
  manager_reviewed_at timestamptz,
  admin_reviewed_by text,
  admin_reviewed_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_recycle_bin (
  id uuid primary key default gen_random_uuid(),
  record_type text not null,
  record_id text not null,
  record_name text not null,
  department_code text,
  deleted_by text not null,
  deletion_reason text not null,
  approval_history jsonb not null default '[]'::jsonb,
  snapshot jsonb not null default '{}'::jsonb,
  deleted_at timestamptz not null default now(),
  retention_until timestamptz not null default (now() + interval '90 days'),
  restored_at timestamptz,
  restored_by text,
  permanently_deleted_at timestamptz,
  permanently_deleted_by text,
  permanent_delete_justification text
);
create index if not exists ems_recycle_bin_active_idx on public.ems_recycle_bin(deleted_at desc) where restored_at is null and permanently_deleted_at is null;

-- ============================================================================
-- 4. MULTI-LEVEL CONFIGURABLE APPROVAL ENGINE
-- ============================================================================
create table if not exists public.ems_approval_policies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,60}$'),
  name text not null,
  request_type text not null,
  department_code text,
  mode text not null default 'sequential' check (mode in ('sequential','parallel','conditional')),
  risk_level text not null default 'normal' check (risk_level in ('low','normal','high','critical')),
  min_amount_inr numeric(14,2) check (min_amount_inr is null or min_amount_inr >= 0),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) >= 1),
  sla_hours integer not null default 48 check (sla_hours between 1 and 720),
  allow_self_approval boolean not null default false,
  active boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_approval_requests (
  id uuid primary key default gen_random_uuid(),
  policy_code text not null references public.ems_approval_policies(code) on delete restrict,
  request_type text not null,
  title text not null check (length(trim(title)) between 3 and 200),
  department_code text,
  requester_employee_id text,
  requester_email text not null,
  amount_inr numeric(14,2),
  risk_level text not null default 'normal' check (risk_level in ('low','normal','high','critical')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Revision Requested','Cancelled','Escalated')),
  current_step integer not null default 1,
  deadline_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_approval_steps (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.ems_approval_requests(id) on delete cascade,
  step_order integer not null check (step_order >= 1),
  approver_role text not null,
  approver_email text,
  delegated_to_email text,
  status text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Revision Requested','Skipped','Escalated')),
  decided_by text,
  decision_note text,
  decided_at timestamptz,
  due_at timestamptz
);
create index if not exists ems_approval_steps_req_idx on public.ems_approval_steps(request_id, step_order);

-- ============================================================================
-- 5. ACCESS REQUESTS & TEMPORARY ACCESS GRANTS
-- ============================================================================
create table if not exists public.ems_access_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id text references public.ems_people(employee_id) on delete set null,
  requester_email text not null,
  module text not null,
  permission_code text not null references public.ems_permissions(code) on delete restrict,
  requested_scope text not null check (requested_scope in ('own','assigned','team','department','assigned_departments','reporting_hierarchy','company')),
  business_justification text not null check (length(trim(business_justification)) between 10 and 2000),
  duration_days integer not null default 7 check (duration_days between 1 and 365),
  status text not null default 'Pending Manager' check (status in ('Pending Manager','Pending Dept Head','Pending Admin','Granted','Rejected','Expired','Revoked')),
  manager_reviewed_by text,
  dept_head_reviewed_by text,
  admin_reviewed_by text,
  decision_note text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_temporary_access_grants (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.ems_access_requests(id) on delete set null,
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  module text not null,
  permission_code text not null references public.ems_permissions(code) on delete restrict,
  scope text not null check (scope in ('own','assigned','team','department','assigned_departments','reporting_hierarchy','company')),
  granted_by text not null,
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by text,
  check (expires_at > starts_at)
);
create index if not exists ems_temp_grants_active_idx on public.ems_temporary_access_grants(employee_id, expires_at) where revoked_at is null;

-- ============================================================================
-- 6. OFFICIAL EMAIL ALIASES, DELEGATIONS & DOCUMENT PERMISSIONS
-- ============================================================================
create table if not exists public.ems_email_aliases (
  alias_email text primary key check (alias_email ~ '^[^@\s]+@techbyhit\.com$'),
  display_name text not null,
  owner_role text not null,
  department_code text,
  verification_status text not null default 'pending' check (verification_status in ('verified','pending','disabled')),
  provider_verified_at timestamptz,
  notes text not null default ''
);

create table if not exists public.ems_email_delegations (
  id uuid primary key default gen_random_uuid(),
  alias_email text not null references public.ems_email_aliases(alias_email) on delete cascade,
  delegate_email text not null,
  permission_code text not null check (permission_code in (
    'view_email_directory','send_own_email','send_alias','access_shared_mailbox',
    'manage_department_mailbox','delegate_email_access','manage_email_signatures',
    'send_company_email','manage_email_aliases'
  )),
  granted_by text not null,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (alias_email, delegate_email, permission_code)
);

create table if not exists public.ems_document_permissions (
  id uuid primary key default gen_random_uuid(),
  document_ref text not null,
  classification text not null check (classification in ('Internal','Department Restricted','Confidential','Executive Restricted','Personal Employee Record')),
  principal_type text not null check (principal_type in ('role','employee','department')),
  principal_id text not null,
  permissions text[] not null default array['view']::text[],
  effect text not null default 'allow' check (effect in ('allow','deny')),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  unique (document_ref, principal_type, principal_id)
);

-- ============================================================================
-- 7. APPEND-ONLY GOVERNANCE AUDIT LOGS (Protected From Modification/Deletion)
-- ============================================================================
create table if not exists public.ems_access_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_email text not null,
  actor_role text not null default 'Unknown',
  action text not null,
  module text not null default 'access_control',
  affected_record text not null default '',
  previous_value jsonb,
  updated_value jsonb,
  result text not null check (result in ('success','denied','failed')),
  ip_address text not null default 'unknown',
  created_at timestamptz not null default now()
);
create index if not exists ems_access_audit_time_idx on public.ems_access_audit_logs(created_at desc);

create or replace function ems_private.protect_audit_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = '42501', message = 'Audit logs are immutable and cannot be modified or deleted';
end $$;
drop trigger if exists ems_access_audit_immutable on public.ems_access_audit_logs;
create trigger ems_access_audit_immutable before update or delete on public.ems_access_audit_logs
for each row execute function ems_private.protect_audit_immutable();

-- ============================================================================
-- 8. ROW LEVEL SECURITY (Deny-by-Default, Strict Admin Controls)
-- ============================================================================
alter table public.ems_roles enable row level security;
alter table public.ems_permissions enable row level security;
alter table public.ems_role_permissions enable row level security;
alter table public.ems_employee_roles enable row level security;
alter table public.ems_employee_permission_overrides enable row level security;
alter table public.ems_departments enable row level security;
alter table public.ems_department_memberships enable row level security;
alter table public.ems_reporting_relationships enable row level security;
alter table public.ems_protected_record_types enable row level security;
alter table public.ems_deletion_requests enable row level security;
alter table public.ems_recycle_bin enable row level security;
alter table public.ems_approval_policies enable row level security;
alter table public.ems_approval_requests enable row level security;
alter table public.ems_approval_steps enable row level security;
alter table public.ems_access_requests enable row level security;
alter table public.ems_temporary_access_grants enable row level security;
alter table public.ems_email_aliases enable row level security;
alter table public.ems_email_delegations enable row level security;
alter table public.ems_document_permissions enable row level security;
alter table public.ems_access_audit_logs enable row level security;

revoke all on public.ems_roles, public.ems_permissions, public.ems_role_permissions,
  public.ems_employee_roles, public.ems_employee_permission_overrides, public.ems_departments,
  public.ems_department_memberships, public.ems_reporting_relationships, public.ems_protected_record_types,
  public.ems_deletion_requests, public.ems_recycle_bin, public.ems_approval_policies,
  public.ems_approval_requests, public.ems_approval_steps, public.ems_access_requests,
  public.ems_temporary_access_grants, public.ems_email_aliases, public.ems_email_delegations,
  public.ems_document_permissions, public.ems_access_audit_logs from public, anon, authenticated;

grant select on public.ems_roles, public.ems_permissions, public.ems_role_permissions,
  public.ems_departments, public.ems_department_memberships, public.ems_reporting_relationships,
  public.ems_protected_record_types, public.ems_approval_policies, public.ems_email_aliases to authenticated;
grant select, insert, update, delete on public.ems_role_permissions, public.ems_employee_roles,
  public.ems_employee_permission_overrides, public.ems_departments, public.ems_department_memberships,
  public.ems_reporting_relationships, public.ems_approval_policies, public.ems_email_aliases,
  public.ems_email_delegations, public.ems_document_permissions to authenticated;
grant select, insert, update on public.ems_deletion_requests, public.ems_recycle_bin,
  public.ems_approval_requests, public.ems_approval_steps, public.ems_access_requests,
  public.ems_temporary_access_grants to authenticated;
grant select, insert on public.ems_access_audit_logs to authenticated;

grant select, insert, update, delete on public.ems_roles, public.ems_permissions, public.ems_role_permissions,
  public.ems_employee_roles, public.ems_employee_permission_overrides, public.ems_departments,
  public.ems_department_memberships, public.ems_reporting_relationships, public.ems_protected_record_types,
  public.ems_deletion_requests, public.ems_recycle_bin, public.ems_approval_policies,
  public.ems_approval_requests, public.ems_approval_steps, public.ems_access_requests,
  public.ems_temporary_access_grants, public.ems_email_aliases, public.ems_email_delegations,
  public.ems_document_permissions to service_role;
grant select, insert on public.ems_access_audit_logs to service_role;

-- Read policies
create policy ems_roles_read on public.ems_roles for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_perms_read on public.ems_permissions for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_rp_read on public.ems_role_permissions for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_rp_admin on public.ems_role_permissions for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_er_read on public.ems_employee_roles for select to authenticated using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id());
create policy ems_er_admin on public.ems_employee_roles for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_ovr_read on public.ems_employee_permission_overrides for select to authenticated using (ems_private.has_role(array['Admin']) or employee_id = ems_private.actor_employee_id());
create policy ems_ovr_admin on public.ems_employee_permission_overrides for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));

create policy ems_depts_read on public.ems_departments for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_depts_admin on public.ems_departments for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_dm_read on public.ems_department_memberships for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_dm_admin on public.ems_department_memberships for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_rr_read on public.ems_reporting_relationships for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_rr_admin on public.ems_reporting_relationships for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));

create policy ems_prot_read on public.ems_protected_record_types for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_delreq_read on public.ems_deletion_requests for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager']) or requested_by = (select a.email from ems_private.actor() a limit 1));
create policy ems_delreq_insert on public.ems_deletion_requests for insert to authenticated with check (requested_by = (select a.email from ems_private.actor() a limit 1));
create policy ems_delreq_update on public.ems_deletion_requests for update to authenticated using (ems_private.has_role(array['Admin','Manager']));
create policy ems_rb_read on public.ems_recycle_bin for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager']));
create policy ems_rb_admin on public.ems_recycle_bin for update to authenticated using (ems_private.has_role(array['Admin']));

create policy ems_apol_read on public.ems_approval_policies for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_apol_admin on public.ems_approval_policies for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_areq_read on public.ems_approval_requests for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager']) or requester_email = (select a.email from ems_private.actor() a limit 1));
create policy ems_areq_insert on public.ems_approval_requests for insert to authenticated with check (requester_email = (select a.email from ems_private.actor() a limit 1));
create policy ems_areq_update on public.ems_approval_requests for update to authenticated using (ems_private.has_role(array['Admin','HR','Manager']));
create policy ems_astep_read on public.ems_approval_steps for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_astep_update on public.ems_approval_steps for update to authenticated using (ems_private.has_role(array['Admin','HR','Manager']));

create policy ems_accreq_read on public.ems_access_requests for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager']) or requester_email = (select a.email from ems_private.actor() a limit 1));
create policy ems_accreq_insert on public.ems_access_requests for insert to authenticated with check (requester_email = (select a.email from ems_private.actor() a limit 1));
create policy ems_accreq_update on public.ems_access_requests for update to authenticated using (ems_private.has_role(array['Admin','Manager']));
create policy ems_tgrant_read on public.ems_temporary_access_grants for select to authenticated using (ems_private.has_role(array['Admin']) or employee_id = ems_private.actor_employee_id());
create policy ems_tgrant_admin on public.ems_temporary_access_grants for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));

create policy ems_aliases_read on public.ems_email_aliases for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_aliases_admin on public.ems_email_aliases for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_edel_read on public.ems_email_delegations for select to authenticated using (ems_private.has_role(array['Admin']) or delegate_email = (select a.email from ems_private.actor() a limit 1));
create policy ems_edel_admin on public.ems_email_delegations for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_docperm_read on public.ems_document_permissions for select to authenticated using (ems_private.has_role(array['Admin','HR']));
create policy ems_docperm_admin on public.ems_document_permissions for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_aaudit_read on public.ems_access_audit_logs for select to authenticated using (ems_private.has_role(array['Admin']));
create policy ems_aaudit_insert on public.ems_access_audit_logs for insert to authenticated with check (actor_email = (select a.email from ems_private.actor() a limit 1));

-- ============================================================================
-- 9. SEED REFERENCE DATA (Idempotent — Zero Real Employee Records!)
-- ============================================================================
insert into public.ems_roles(code, name, category, is_system_role, rank_order, description) values
  ('system_admin', 'System Administrator', 'system', true, 1, 'Separate technical access role; never auto-granted to executives.'),
  ('ceo', 'CEO', 'executive', false, 10, 'Chief Executive Officer — Sidhu. Strategic corporate oversight.'),
  ('coo', 'COO', 'executive', false, 20, 'Chief Operating Officer — Mandeep. Business & administrative oversight.'),
  ('cto', 'CTO', 'executive', false, 20, 'Chief Technology Officer — Abhinav. Technical operations oversight.'),
  ('general_manager', 'General Manager', 'management', false, 30, 'General Manager — Sesha Reddy. Cross-department coordination.'),
  ('finance_manager', 'Finance Manager', 'management', false, 40, 'Finance Manager — Raju. Finance & accounts operations.'),
  ('hr_manager', 'HR Manager', 'management', false, 40, 'HR Manager — Altaf. People, recruitment & HR operations.'),
  ('product_manager', 'Product Manager', 'management', false, 40, 'Product Manager — Irfan. Product & roadmap operations.'),
  ('marketing_manager', 'Marketing Manager', 'management', false, 40, 'Marketing Manager — Ramu. Marketing & growth operations.'),
  ('department_head', 'Department Head', 'management', false, 50, 'Leads an assigned department.'),
  ('team_leader', 'Team Leader', 'team', false, 60, 'Leads an assigned team.'),
  ('employee', 'Employee', 'staff', false, 70, 'Standard full-time/part-time employee.'),
  ('trainee', 'Trainee', 'staff', false, 80, 'Training program participant.'),
  ('intern', 'Intern', 'staff', false, 90, 'Internship program participant.')
on conflict (code) do nothing;

insert into public.ems_permissions(code, name, group_name, description) values
  ('view', 'View', 'core', 'View authorized records'),
  ('create', 'Create', 'core', 'Create new records'),
  ('edit', 'Edit', 'core', 'Modify existing records'),
  ('delete', 'Delete', 'core', 'Request or perform authorized deletion'),
  ('soft_delete', 'Soft Delete', 'data', 'Move records to the recycle bin'),
  ('restore', 'Restore', 'data', 'Restore deleted records'),
  ('permanent_delete', 'Permanent Delete', 'data', 'Permanently remove eligible records'),
  ('assign', 'Assign', 'workflow', 'Assign tasks, projects and responsibilities'),
  ('reassign', 'Reassign', 'workflow', 'Transfer ownership or responsibility'),
  ('approve', 'Approve', 'workflow', 'Approve submitted requests'),
  ('reject', 'Reject', 'workflow', 'Reject requests with reasons'),
  ('review', 'Review', 'workflow', 'Review records before approval'),
  ('publish', 'Publish', 'document', 'Publish announcements and documents'),
  ('archive', 'Archive', 'data', 'Archive completed or inactive records'),
  ('download', 'Download', 'data', 'Download authorized files'),
  ('export', 'Export', 'data', 'Export authorized reports and records'),
  ('import', 'Import', 'data', 'Import validated records'),
  ('share', 'Share', 'communication', 'Share records with authorized users'),
  ('invite', 'Invite', 'admin', 'Invite employees or team members'),
  ('suspend', 'Suspend', 'admin', 'Suspend employee access'),
  ('manage', 'Manage', 'admin', 'Manage authorized module configurations'),
  ('delegate', 'Delegate', 'workflow', 'Temporarily delegate approved responsibilities')
on conflict (code) do nothing;

insert into public.ems_departments(code, name, category, executive_oversight, official_alias, alias_verified) values
  -- Technical Operations (CTO)
  ('software_engineering', 'Software Engineering', 'Technical Operations', 'CTO', 'cto@techbyhit.com', true),
  ('ai_ml_data', 'AI/ML & Data', 'Technical Operations', 'CTO', null, false),
  ('cloud_devops', 'Cloud & DevOps', 'Technical Operations', 'CTO', null, false),
  ('ui_ux_design', 'UI/UX Design', 'Technical Operations', 'CTO', null, false),
  ('cybersecurity', 'Cybersecurity', 'Technical Operations', 'CTO', null, false),
  ('quality_assurance', 'Quality Assurance', 'Technical Operations', 'CTO', null, false),
  ('product_management', 'Product Management', 'Technical Operations', 'CTO', 'product@techbyhit.com', true),
  ('project_management', 'Project Management', 'Technical Operations', 'CTO', null, false),
  -- Business Operations (COO)
  ('business_development', 'Business Development', 'Business Operations', 'COO', 'coo@techbyhit.com', true),
  ('sales', 'Sales', 'Business Operations', 'COO', null, false),
  ('marketing', 'Marketing', 'Business Operations', 'COO', 'marketing@techbyhit.com', true),
  ('client_relations', 'Client Relations', 'Business Operations', 'COO', null, false),
  ('corporate_partnerships', 'Corporate Partnerships', 'Business Operations', 'COO', null, false),
  ('international_business', 'International Business', 'Business Operations', 'COO', null, false),
  ('customer_support', 'Customer Support', 'Business Operations', 'COO', 'support@techbyhit.com', true),
  -- HR, Finance & Administration (COO / CEO oversight)
  ('human_resources', 'Human Resources', 'HR, Finance & Administration', 'COO', 'hr@techbyhit.com', true),
  ('recruitment', 'Recruitment', 'HR, Finance & Administration', 'COO', 'careers@techbyhit.com', true),
  ('employee_management', 'Employee Management', 'HR, Finance & Administration', 'COO', 'hr@techbyhit.com', true),
  ('training_internships', 'Training & Internships', 'HR, Finance & Administration', 'COO', null, false),
  ('finance_accounts', 'Finance & Accounts', 'HR, Finance & Administration', 'COO', 'finance@techbyhit.com', false),
  ('payroll', 'Payroll', 'HR, Finance & Administration', 'COO', 'finance@techbyhit.com', false),
  ('administration', 'Administration', 'HR, Finance & Administration', 'COO', 'gm@techbyhit.com', true),
  ('legal_compliance', 'Legal & Compliance', 'HR, Finance & Administration', 'CEO', 'ceo@techbyhit.com', true),
  ('asset_management', 'Asset Management', 'HR, Finance & Administration', 'COO', null, false)
on conflict (code) do nothing;

insert into public.ems_email_aliases(alias_email, display_name, owner_role, department_code, verification_status, notes) values
  ('ceo@techbyhit.com', 'CEO Office — Sidhu', 'ceo', 'legal_compliance', 'verified', 'Executive alias'),
  ('coo@techbyhit.com', 'COO Office — Mandeep', 'coo', 'business_development', 'verified', 'Executive alias'),
  ('cto@techbyhit.com', 'CTO Office — Abhinav', 'cto', 'software_engineering', 'verified', 'Executive alias'),
  ('gm@techbyhit.com', 'General Manager — Sesha Reddy', 'general_manager', 'administration', 'verified', 'Corporate coordination alias'),
  ('hr@techbyhit.com', 'HR Manager — Altaf', 'hr_manager', 'human_resources', 'verified', 'HR operations alias'),
  ('finance@techbyhit.com', 'Finance Manager — Raju', 'finance_manager', 'finance_accounts', 'pending', 'Pending verification with email provider'),
  ('product@techbyhit.com', 'Product Manager — Irfan', 'product_manager', 'product_management', 'verified', 'Product department alias'),
  ('marketing@techbyhit.com', 'Marketing Manager — Ramu', 'marketing_manager', 'marketing', 'verified', 'Marketing department alias')
on conflict (alias_email) do nothing;

insert into public.ems_protected_record_types(record_type, label, retention_days, allow_permanent_delete, alternative_workflow) values
  ('employee_profile', 'Employee Profiles', 2555, false, 'Mark inactive / archive'),
  ('executive_profile', 'Executive Profiles', 3650, false, 'Administrator-approved archival'),
  ('attendance_record', 'Attendance Records', 1825, false, 'Attendance correction request'),
  ('approved_leave', 'Approved Leave Records', 1825, false, 'Leave cancellation / adjustment'),
  ('payroll_record', 'Payroll Records', 2920, false, 'Reversal / adjustment entry'),
  ('financial_transaction', 'Financial Transactions', 2920, false, 'Reversal journal entry'),
  ('invoice', 'Invoices', 2920, false, 'Credit note / void invoice'),
  ('official_document', 'Official Company Documents', 3650, false, 'Revoke and supersede'),
  ('issued_certificate', 'Issued Certificates', 3650, false, 'Revoke certificate'),
  ('signed_agreement', 'Signed Agreements', 3650, false, 'Addendum / termination record'),
  ('completed_approval', 'Completed Approvals', 2555, false, 'Immutable history'),
  ('security_log', 'Security & Audit Logs', 2555, false, 'Immutable — deletion prohibited'),
  ('backup_record', 'Backup Records', 365, false, 'Retention policy only')
on conflict (record_type) do nothing;

insert into public.ems_approval_policies(code, name, request_type, mode, risk_level, min_amount_inr, steps, sla_hours, allow_self_approval) values
  ('routine_leave', 'Routine Leave', 'leave', 'sequential', 'low', null, '[{"role":"reporting_manager","label":"Reporting Manager"},{"role":"hr_manager","label":"HR Manager"}]'::jsonb, 48, false),
  ('extended_leave', 'Extended Leave', 'extended_leave', 'sequential', 'normal', null, '[{"role":"reporting_manager","label":"Reporting Manager"},{"role":"general_manager","label":"General Manager"},{"role":"hr_manager","label":"HR Manager"}]'::jsonb, 72, false),
  ('technical_project', 'Technical Project', 'technical_project', 'sequential', 'normal', null, '[{"role":"product_manager","label":"Product Manager"},{"role":"cto","label":"CTO"}]'::jsonb, 48, false),
  ('marketing_campaign', 'Marketing Campaign', 'marketing_campaign', 'sequential', 'normal', null, '[{"role":"marketing_manager","label":"Marketing Manager"},{"role":"general_manager","label":"General Manager"},{"role":"coo","label":"COO"}]'::jsonb, 48, false),
  ('recruitment', 'Recruitment Request', 'recruitment', 'sequential', 'normal', null, '[{"role":"hr_manager","label":"HR Manager"},{"role":"general_manager","label":"General Manager"},{"role":"executive","label":"Relevant Executive"}]'::jsonb, 72, false),
  ('employee_promotion', 'Employee Promotion', 'promotion', 'sequential', 'high', null, '[{"role":"department_head","label":"Department Head"},{"role":"hr_manager","label":"HR Manager"},{"role":"general_manager","label":"General Manager"},{"role":"executive","label":"Executive Oversight"}]'::jsonb, 96, false),
  ('expense_reimbursement', 'Expense Reimbursement', 'expense', 'sequential', 'normal', null, '[{"role":"reporting_manager","label":"Manager"},{"role":"finance_manager","label":"Finance Manager"},{"role":"authorized_approver","label":"Authorized Approver"}]'::jsonb, 72, false),
  ('major_expenditure', 'Major Expenditure', 'major_expenditure', 'sequential', 'critical', 50000, '[{"role":"finance_manager","label":"Finance Manager"},{"role":"coo","label":"COO"},{"role":"ceo","label":"CEO"}]'::jsonb, 96, false),
  ('official_letter', 'Official Company Letter', 'official_letter', 'sequential', 'high', null, '[{"role":"hr_manager","label":"HR Manager"},{"role":"authorized_signatory","label":"Authorized Signatory"}]'::jsonb, 48, false),
  ('sensitive_deletion', 'Sensitive Record Deletion', 'deletion', 'sequential', 'critical', null, '[{"role":"department_head","label":"Department Head"},{"role":"system_admin","label":"System Administrator"}]'::jsonb, 72, false),
  ('permission_change', 'Permission Change', 'permission_change', 'sequential', 'critical', null, '[{"role":"system_admin","label":"System Administrator"}]'::jsonb, 24, false),
  ('executive_profile_change', 'Executive Profile Change', 'executive_profile', 'sequential', 'critical', null, '[{"role":"ceo","label":"Authorized Management"},{"role":"system_admin","label":"System Administrator"}]'::jsonb, 72, false)
on conflict (code) do nothing;

-- Atomic multi-level approval step decision RPC (blocks self-approval!)
create or replace function public.ems_decide_approval_step(
  p_step_id uuid,
  p_decision text,
  p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor record;
  v_step public.ems_approval_steps%ROWTYPE;
  v_req public.ems_approval_requests%ROWTYPE;
  v_policy public.ems_approval_policies%ROWTYPE;
  v_next_pending integer;
  v_ts timestamptz := pg_catalog.clock_timestamp();
begin
  select * into v_actor from ems_private.actor();
  if not found then raise exception using errcode = '42501', message = 'Workspace access required'; end if;
  if p_decision not in ('Approved','Rejected','Revision Requested') then
    raise exception using errcode = '22023', message = 'Invalid approval decision';
  end if;

  select * into v_step from public.ems_approval_steps where id = p_step_id for update;
  if not found then raise exception using errcode = '22023', message = 'Approval step not found'; end if;
  select * into v_req from public.ems_approval_requests where id = v_step.request_id for update;
  select * into v_policy from public.ems_approval_policies where code = v_req.policy_code;

  if v_step.status <> 'Pending' then
    raise exception using errcode = '22023', message = 'Approval step already decided';
  end if;
  if not coalesce(v_policy.allow_self_approval, false) and lower(v_req.requester_email) = lower(v_actor.email) then
    raise exception using errcode = '42501', message = 'Self-approval is prohibited for this request';
  end if;

  update public.ems_approval_steps
     set status = p_decision, decided_by = v_actor.email, decision_note = p_note, decided_at = v_ts
   where id = p_step_id;

  if p_decision = 'Rejected' then
    update public.ems_approval_requests set status = 'Rejected', updated_at = v_ts where id = v_req.id;
  elsif p_decision = 'Revision Requested' then
    update public.ems_approval_requests set status = 'Revision Requested', updated_at = v_ts where id = v_req.id;
  else
    select min(step_order) into v_next_pending from public.ems_approval_steps where request_id = v_req.id and status = 'Pending';
    if v_next_pending is null then
      update public.ems_approval_requests set status = 'Approved', updated_at = v_ts where id = v_req.id;
    else
      update public.ems_approval_requests set current_step = v_next_pending, updated_at = v_ts where id = v_req.id;
    end if;
  end if;

  insert into public.ems_access_audit_logs(actor_email, actor_role, action, module, affected_record, updated_value, result)
  values (v_actor.email, v_actor.role, 'approval_step_' || lower(replace(p_decision, ' ', '_')), 'approvals', v_req.id::text, jsonb_build_object('stepOrder', v_step.step_order, 'decision', p_decision, 'note', p_note), 'success');

  return jsonb_build_object('ok', true, 'decision', p_decision, 'nextStep', v_next_pending);
end $$;
revoke all on function public.ems_decide_approval_step(uuid, text, text) from public, anon, authenticated;
grant execute on function public.ems_decide_approval_step(uuid, text, text) to authenticated;

commit;
