-- TechbyHIT One — Enterprise Corporate OS Master Data & Business Modules
-- Additive, versioned, backward-compatible. Target: staging first (never auto-apply to production!).
-- Corrects HR Manager legal/display name to Althaf (althaf@techbyhit.com).
-- Does NOT fabricate personal contact details, joining dates, salaries, or employment documents.

-- Update HR Manager name spelling from Altaf -> Althaf safely
update public.ems_roles
   set description = 'HR Manager — Althaf. People, recruitment & HR operations.'
 where code = 'hr_manager';

-- Official Master Employee Directory (authoritative reference; preserves existing workspace records)
create table if not exists public.ems_employee_master_directory (
  employee_id text primary key check (employee_id ~ '^TBH26[A-Z]{2,4}[0-9]{3}$'),
  rank_order integer not null unique,
  display_name text not null,
  designation text not null,
  primary_email text not null unique check (primary_email ~ '^[^@\s]+@techbyhit\.com$'),
  official_alias text check (official_alias is null or official_alias ~ '^[^@\s]+@techbyhit\.com$'),
  alias_verification_status text not null default 'verified' check (alias_verification_status in ('verified','pending','proposed')),
  role_code text not null references public.ems_roles(code) on delete restrict,
  reports_to_designation text not null,
  executive_oversight text not null,
  parent_department text not null,
  identity_verification_note text not null default 'Pending ownership & ID verification before Auth linking',
  updated_at timestamptz not null default now()
);

insert into public.ems_employee_master_directory(employee_id, rank_order, display_name, designation, primary_email, official_alias, alias_verification_status, role_code, reports_to_designation, executive_oversight, parent_department) values
  ('TBH26CEO247', 1, 'Sidhu', 'Founder, Chairman & CEO', 'sidhukoda@techbyhit.com', 'ceo@techbyhit.com', 'verified', 'ceo', 'None', 'Corporate governance', 'Executive Management'),
  ('TBH26COO248', 2, 'Mandeep', 'Chief Operating Officer', 'manideep@techbyhit.com', 'coo@techbyhit.com', 'verified', 'coo', 'CEO', 'CEO', 'Executive Management'),
  ('TBH26GM249', 3, 'Sesha Reddy', 'General Manager', 'seshareddy@techbyhit.com', 'gm@techbyhit.com', 'verified', 'general_manager', 'COO', 'COO and CTO', 'Executive Management'),
  ('TBH26CTO250', 4, 'Abhinav', 'Chief Technology Officer', 'abhinav@techbyhit.com', 'cto@techbyhit.com', 'verified', 'cto', 'CEO', 'CEO', 'Executive Management'),
  ('TBH26FIN251', 5, 'Raju', 'Finance Manager', 'raju@techbyhit.com', 'finance@techbyhit.com', 'pending', 'finance_manager', 'GM', 'COO and CEO', 'HR, Finance & Administration'),
  ('TBH26HR252', 6, 'Althaf', 'HR Manager', 'althaf@techbyhit.com', 'hr@techbyhit.com', 'verified', 'hr_manager', 'GM', 'COO', 'HR, Finance & Administration'),
  ('TBH26PM253', 7, 'Irfan', 'Product Manager', 'irfan@techbyhit.com', 'product@techbyhit.com', 'verified', 'product_manager', 'GM', 'CTO', 'Technical Operations'),
  ('TBH26MKT254', 8, 'Ramu', 'Marketing Manager', 'gaddamramu@techbyhit.com', 'marketing@techbyhit.com', 'verified', 'marketing_manager', 'GM', 'COO', 'Business Operations')
on conflict (employee_id) do update set
  display_name = excluded.display_name,
  designation = excluded.designation,
  primary_email = excluded.primary_email,
  official_alias = excluded.official_alias,
  alias_verification_status = excluded.alias_verification_status,
  reports_to_designation = excluded.reports_to_designation,
  executive_oversight = excluded.executive_oversight,
  parent_department = excluded.parent_department,
  updated_at = now();

-- Allow 'proposed' status in ems_email_aliases & expand to all 23 directory addresses
alter table public.ems_email_aliases drop constraint if exists ems_email_aliases_verification_status_check;
alter table public.ems_email_aliases add constraint ems_email_aliases_verification_status_check
  check (verification_status in ('verified','pending','proposed','disabled'));

update public.ems_email_aliases set display_name = 'HR Manager — Althaf' where alias_email = 'hr@techbyhit.com';

insert into public.ems_email_aliases(alias_email, display_name, owner_role, department_code, verification_status, notes) values
  ('engineering@techbyhit.com', 'Engineering', 'department_head', 'software_engineering', 'proposed', 'Proposed alias — not yet provisioned'),
  ('business@techbyhit.com', 'Business Development', 'department_head', 'business_development', 'proposed', 'Proposed alias — not yet provisioned'),
  ('sales@techbyhit.com', 'Sales', 'department_head', 'sales', 'proposed', 'Proposed alias — not yet provisioned'),
  ('support@techbyhit.com', 'Customer Support', 'department_head', 'customer_support', 'proposed', 'Proposed alias — not yet provisioned'),
  ('recruitment@techbyhit.com', 'Recruitment', 'hr_manager', 'recruitment', 'proposed', 'Proposed alias — not yet provisioned'),
  ('careers@techbyhit.com', 'Careers', 'hr_manager', 'recruitment', 'proposed', 'Proposed alias — not yet provisioned'),
  ('internships@techbyhit.com', 'Internships', 'hr_manager', 'training_internships', 'proposed', 'Proposed alias — not yet provisioned'),
  ('accounts@techbyhit.com', 'Accounts', 'finance_manager', 'finance_accounts', 'proposed', 'Proposed alias — not yet provisioned'),
  ('billing@techbyhit.com', 'Billing', 'finance_manager', 'finance_accounts', 'proposed', 'Proposed alias — not yet provisioned'),
  ('administration@techbyhit.com', 'Administration', 'general_manager', 'administration', 'proposed', 'Proposed alias — not yet provisioned'),
  ('legal@techbyhit.com', 'Legal', 'ceo', 'legal_compliance', 'proposed', 'Proposed alias — not yet provisioned'),
  ('security@techbyhit.com', 'Security', 'cto', 'cybersecurity', 'proposed', 'Proposed alias — not yet provisioned'),
  ('partnerships@techbyhit.com', 'Partnerships', 'coo', 'corporate_partnerships', 'proposed', 'Proposed alias — not yet provisioned'),
  ('projects@techbyhit.com', 'Projects', 'product_manager', 'project_management', 'proposed', 'Proposed alias — not yet provisioned'),
  ('info@techbyhit.com', 'General Enquiries', 'general_manager', 'administration', 'proposed', 'Proposed alias — not yet provisioned')
on conflict (alias_email) do nothing;

-- Expand ems_departments category check for Executive Management & seed missing subdepartments (vacant heads left NULL)
alter table public.ems_departments drop constraint if exists ems_departments_category_check;
alter table public.ems_departments add constraint ems_departments_category_check
  check (category in ('Executive Management','Technical Operations','Business Operations','HR, Finance & Administration'));

insert into public.ems_departments(code, name, category, executive_oversight, official_alias, alias_verified) values
  ('executive_management', 'Executive Management', 'Executive Management', 'CEO', 'ceo@techbyhit.com', true),
  ('software_development', 'Software Development', 'Technical Operations', 'CTO', 'engineering@techbyhit.com', false),
  ('web_development', 'Web Development', 'Technical Operations', 'CTO', null, false),
  ('mobile_app_dev', 'Mobile Application Development', 'Technical Operations', 'CTO', null, false),
  ('research_development', 'Research & Development', 'Technical Operations', 'CTO', null, false),
  ('it_infrastructure', 'IT Infrastructure', 'Technical Operations', 'CTO', null, false),
  ('customer_success', 'Customer Success', 'Business Operations', 'COO', null, false),
  ('business_analytics', 'Business Analytics', 'Business Operations', 'COO', null, false),
  ('facilities_management', 'Facilities Management', 'HR, Finance & Administration', 'COO', null, false)
on conflict (code) do nothing;

-- Expand approval policies to all 24 default workflows
insert into public.ems_approval_policies(code, name, request_type, mode, risk_level, min_amount_inr, steps, sla_hours, allow_self_approval) values
  ('attendance_correction', 'Attendance Correction', 'attendance_correction', 'sequential', 'low', null, '[{"role":"reporting_manager","label":"Manager"},{"role":"hr_manager","label":"HR"}]'::jsonb, 48, false),
  ('task_completion', 'Task Completion', 'task_completion', 'sequential', 'low', null, '[{"role":"team_leader","label":"Team Leader / Dept Manager"}]'::jsonb, 24, false),
  ('department_project', 'Department Project', 'department_project', 'sequential', 'normal', null, '[{"role":"department_head","label":"Department Manager"},{"role":"general_manager","label":"General Manager"}]'::jsonb, 48, false),
  ('technical_release', 'Technical Release', 'technical_release', 'sequential', 'high', null, '[{"role":"technical_reviewer","label":"Authorized Technical Reviewer"},{"role":"cto","label":"CTO"}]'::jsonb, 48, false),
  ('employee_onboarding', 'Employee Onboarding', 'employee_onboarding', 'sequential', 'normal', null, '[{"role":"hr_manager","label":"HR"},{"role":"department_head","label":"Authorized Manager"},{"role":"system_admin","label":"Admin Activation"}]'::jsonb, 48, false),
  ('employee_transfer', 'Employee Transfer', 'employee_transfer', 'sequential', 'normal', null, '[{"role":"department_head","label":"Department Managers"},{"role":"hr_manager","label":"HR"},{"role":"general_manager","label":"GM"}]'::jsonb, 72, false),
  ('employee_termination', 'Employee Termination', 'employee_termination', 'sequential', 'critical', null, '[{"role":"hr_manager","label":"HR"},{"role":"general_manager","label":"GM"},{"role":"executive","label":"Authorized Executive"}]'::jsonb, 72, false),
  ('salary_change', 'Salary Change', 'salary_change', 'sequential', 'critical', null, '[{"role":"hr_manager","label":"HR"},{"role":"finance_manager","label":"Finance"},{"role":"executive","label":"Authorized Executive"}]'::jsonb, 72, false),
  ('payroll_approval', 'Payroll Approval', 'payroll', 'sequential', 'critical', null, '[{"role":"finance_manager","label":"Finance Preparation"},{"role":"independent_approver","label":"Independent Approver"}]'::jsonb, 48, false),
  ('document_cancellation', 'Sensitive Document Cancellation', 'document_cancellation', 'sequential', 'high', null, '[{"role":"department_head","label":"Department Manager"},{"role":"authorized_signatory","label":"Authorized Signatory"}]'::jsonb, 48, false),
  ('routine_deletion', 'Routine Deletion', 'routine_deletion', 'sequential', 'normal', null, '[{"role":"department_head","label":"Department Manager"}]'::jsonb, 48, false),
  ('temporary_access', 'Temporary Access', 'temporary_access', 'sequential', 'high', null, '[{"role":"reporting_manager","label":"Manager"},{"role":"resource_owner","label":"Resource Owner"},{"role":"system_admin","label":"Administrator"}]'::jsonb, 24, false)
on conflict (code) do nothing;

-- TechbyHIT Connect default channel registry (18 channels)
create table if not exists public.ems_default_channels (
  code text primary key,
  name text not null unique,
  scope text not null check (scope in ('Company-wide','Management','Department')),
  department_code text,
  confidential boolean not null default false,
  description text not null default ''
);
insert into public.ems_default_channels(code, name, scope, department_code, confidential) values
  ('company_announcements', 'Company Announcements', 'Company-wide', null, false),
  ('general_discussion', 'General Discussion', 'Company-wide', null, false),
  ('company_updates', 'Company Updates', 'Company-wide', null, false),
  ('executive_management', 'Executive Management', 'Management', 'executive_management', true),
  ('management_coordination', 'Management Coordination', 'Management', 'executive_management', true),
  ('department_managers', 'Department Managers', 'Management', 'executive_management', true),
  ('dept_tech_ops', 'Technical Operations', 'Department', 'software_engineering', false),
  ('dept_engineering', 'Engineering', 'Department', 'software_engineering', false),
  ('dept_product', 'Product Management', 'Department', 'product_management', false),
  ('dept_biz_ops', 'Business Operations', 'Department', 'business_development', false),
  ('dept_marketing', 'Marketing', 'Department', 'marketing', false),
  ('dept_sales', 'Sales', 'Department', 'sales', false),
  ('dept_hr', 'Human Resources', 'Department', 'human_resources', true),
  ('dept_finance', 'Finance', 'Department', 'finance_accounts', true),
  ('dept_recruitment', 'Recruitment', 'Department', 'recruitment', true),
  ('dept_internships', 'Internships', 'Department', 'training_internships', false),
  ('dept_support', 'Customer Support', 'Department', 'customer_support', false),
  ('dept_admin', 'Administration', 'Department', 'administration', false)
on conflict (code) do nothing;

-- ============================================================================
-- FINANCE & PAYROLL OPERATIONS (Strict SoD: Creator != Reviewer != Approver != Executor)
-- ============================================================================
create table if not exists public.ems_budgets (
  id uuid primary key default gen_random_uuid(),
  department_code text not null,
  fiscal_year text not null check (fiscal_year ~ '^FY\d{2}-\d{2}$'),
  allocated_inr numeric(14,2) not null check (allocated_inr >= 0),
  committed_inr numeric(14,2) not null default 0 check (committed_inr >= 0),
  spent_inr numeric(14,2) not null default 0 check (spent_inr >= 0),
  status text not null default 'Draft' check (status in ('Draft','Pending Approval','Approved','Closed')),
  created_by text not null,
  approved_by text,
  created_at timestamptz not null default now(),
  unique (department_code, fiscal_year)
);
create table if not exists public.ems_vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null, contact_email text not null default '', category text not null default 'General',
  tax_ref_masked text not null default '', status text not null default 'Active' check (status in ('Active','Inactive')),
  created_by text not null, created_at timestamptz not null default now()
);
create table if not exists public.ems_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  invoice_type text not null check (invoice_type in ('payable','receivable')),
  party_name text not null, amount_inr numeric(14,2) not null check (amount_inr > 0),
  due_date date not null,
  status text not null default 'Draft' check (status in ('Draft','Under Review','Approved','Paid','Void')),
  creator_email text not null, reviewer_email text, approver_email text, executor_email text,
  notes text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.ems_financial_ledger (
  id uuid primary key default gen_random_uuid(),
  reference_no text not null unique,
  entry_type text not null check (entry_type in ('income','expense','payroll','reimbursement','reversal')),
  department_code text, amount_inr numeric(14,2) not null check (amount_inr > 0),
  description text not null, creator_email text not null, reviewer_email text, approver_email text, executor_email text,
  status text not null default 'Pending' check (status in ('Pending','Reviewed','Approved','Settled','Reversed')),
  reversal_of_id uuid references public.ems_financial_ledger(id) on delete restrict,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- BUSINESS DEVELOPMENT, SALES & INTERNATIONAL CRM
-- ============================================================================
create table if not exists public.ems_crm_leads (
  id uuid primary key default gen_random_uuid(),
  lead_code text not null unique,
  company_name text not null, contact_name text not null,
  contact_email text not null default '', country text not null default 'India',
  industry text not null default '', estimated_value_inr numeric(14,2) not null default 0 check (estimated_value_inr >= 0),
  stage text not null default 'New Lead' check (stage in ('New Lead','Contacted','Qualified','Meeting Scheduled','Proposal Sent','Negotiation','Won','Lost','Client Onboarding')),
  owner_email text not null, follow_up_date date, notes text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ============================================================================
-- PRODUCT & TECHNICAL OPERATIONS (CTO approval for major releases)
-- ============================================================================
create table if not exists public.ems_products (
  id uuid primary key default gen_random_uuid(),
  code text not null unique, name text not null, description text not null default '',
  owner_email text not null, status text not null default 'Active' check (status in ('Idea','Discovery','Active','Maintenance','Retired')),
  created_at timestamptz not null default now()
);
create table if not exists public.ems_product_features (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.ems_products(id) on delete cascade,
  title text not null, stage text not null default 'Idea' check (stage in ('Idea','Requirement','Product Review','Technical Review','Development','Testing','Approval','Release','Monitoring')),
  priority text not null default 'Medium' check (priority in ('Low','Medium','High','Critical')),
  assignee_email text, target_sprint text, created_by text not null, created_at timestamptz not null default now()
);
create table if not exists public.ems_releases (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.ems_products(id) on delete cascade,
  version_tag text not null, release_type text not null default 'minor' check (release_type in ('patch','minor','major')),
  summary text not null default '', status text not null default 'Draft' check (status in ('Draft','Pending CTO Approval','Approved','Released','Rolled Back')),
  requested_by text not null, cto_approved_by text, cto_approved_at timestamptz, released_at timestamptz,
  created_at timestamptz not null default now(), unique (product_id, version_tag)
);

-- ============================================================================
-- CUSTOMER SUPPORT OPERATIONS
-- ============================================================================
create table if not exists public.ems_support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_no text not null unique,
  source text not null default 'client' check (source in ('client','internal')),
  subject text not null, description text not null default '',
  client_ref text, assignee_email text,
  priority text not null default 'Medium' check (priority in ('Low','Medium','High','Urgent')),
  status text not null default 'Open' check (status in ('Open','Assigned','In Progress','Waiting for Response','Resolved','Closed','Reopened')),
  sla_due_at timestamptz, escalated boolean not null default false,
  created_by text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- RLS & Least Privilege on all new Corporate OS tables
alter table public.ems_employee_master_directory enable row level security;
alter table public.ems_default_channels enable row level security;
alter table public.ems_budgets enable row level security;
alter table public.ems_vendors enable row level security;
alter table public.ems_invoices enable row level security;
alter table public.ems_financial_ledger enable row level security;
alter table public.ems_crm_leads enable row level security;
alter table public.ems_products enable row level security;
alter table public.ems_product_features enable row level security;
alter table public.ems_releases enable row level security;
alter table public.ems_support_tickets enable row level security;

revoke all on public.ems_employee_master_directory, public.ems_default_channels, public.ems_budgets,
  public.ems_vendors, public.ems_invoices, public.ems_financial_ledger, public.ems_crm_leads,
  public.ems_products, public.ems_product_features, public.ems_releases, public.ems_support_tickets
  from public, anon, authenticated;

grant select on public.ems_employee_master_directory, public.ems_default_channels to authenticated;
grant select, insert, update on public.ems_budgets, public.ems_vendors, public.ems_invoices, public.ems_financial_ledger,
  public.ems_crm_leads, public.ems_products, public.ems_product_features, public.ems_releases, public.ems_support_tickets
  to authenticated;
grant select, insert, update, delete on public.ems_employee_master_directory, public.ems_default_channels, public.ems_budgets,
  public.ems_vendors, public.ems_invoices, public.ems_financial_ledger, public.ems_crm_leads,
  public.ems_products, public.ems_product_features, public.ems_releases, public.ems_support_tickets
  to service_role;

create policy ems_mdir_read on public.ems_employee_master_directory for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_dch_read on public.ems_default_channels for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_bud_rw on public.ems_budgets for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_vnd_rw on public.ems_vendors for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_inv_rw on public.ems_invoices for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_ldg_rw on public.ems_financial_ledger for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_crm_rw on public.ems_crm_leads for all to authenticated using (ems_private.has_role(array['Admin','Manager'])) with check (ems_private.has_role(array['Admin','Manager']));
create policy ems_prod_rw on public.ems_products for all to authenticated using (ems_private.has_role(array['Admin','Manager','Employee'])) with check (ems_private.has_role(array['Admin','Manager']));
create policy ems_pf_rw on public.ems_product_features for all to authenticated using (ems_private.has_role(array['Admin','Manager','Employee'])) with check (ems_private.has_role(array['Admin','Manager']));
create policy ems_rel_rw on public.ems_releases for all to authenticated using (ems_private.has_role(array['Admin','Manager'])) with check (ems_private.has_role(array['Admin','Manager']));
create policy ems_tkt_rw on public.ems_support_tickets for all to authenticated using (ems_private.has_role(array['Admin','Manager','Employee','HR'])) with check (ems_private.has_role(array['Admin','Manager','Employee','HR']));
