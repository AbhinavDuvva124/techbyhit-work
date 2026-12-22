-- TechbyHIT One EMS: HR, Talent, Recruitment, Offboarding, Documents, Performance & Finance Migration
begin;

-- ============================================================================
-- 1. EXTENDED EMPLOYEE PROFILES (Public-Safe vs Strictly Confidential)
-- ============================================================================
create table if not exists public.ems_employee_profiles (
  employee_id text primary key references public.ems_people(employee_id) on delete restrict,
  phone text not null default '',
  personal_email text not null default '',
  date_of_birth date,
  location text not null default '',
  employment_type text not null default 'Full-time' check (employment_type in ('Full-time','Part-time','Contract','Intern','Consultant')),
  bio text not null default '',
  skills text[] not null default array[]::text[],
  qualifications jsonb not null default '[]'::jsonb check (jsonb_typeof(qualifications) = 'array'),
  experience jsonb not null default '[]'::jsonb check (jsonb_typeof(experience) = 'array'),
  certifications jsonb not null default '[]'::jsonb check (jsonb_typeof(certifications) = 'array'),
  training_history jsonb not null default '[]'::jsonb check (jsonb_typeof(training_history) = 'array'),
  emergency_contact_name text not null default '',
  emergency_contact_phone text not null default '',
  emergency_contact_relation text not null default '',
  updated_at timestamptz not null default now()
);

-- Confidential table: NEVER returned in directory responses. Only Admin and owning employee.
create table if not exists public.ems_employee_confidential (
  employee_id text primary key references public.ems_people(employee_id) on delete restrict,
  bank_name text not null default '',
  bank_account_last4 text not null default '' check (bank_account_last4 = '' or bank_account_last4 ~ '^[0-9]{4}$'),
  bank_ifsc text not null default '',
  pan_masked text not null default '',
  uan_number text not null default '',
  address text not null default '',
  updated_by text not null,
  updated_at timestamptz not null default now()
);

alter table public.ems_employee_profiles enable row level security;
alter table public.ems_employee_confidential enable row level security;
revoke all on public.ems_employee_profiles, public.ems_employee_confidential from public, anon, authenticated;
grant select, insert, update on public.ems_employee_profiles, public.ems_employee_confidential to authenticated, service_role;

create policy ems_ep_read on public.ems_employee_profiles for select to authenticated using (
  ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id() or ems_private.is_manager_of(employee_id)
);
create policy ems_ep_write on public.ems_employee_profiles for all to authenticated using (
  ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id()
) with check (
  ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id()
);

create policy ems_ec_read on public.ems_employee_confidential for select to authenticated using (
  ems_private.has_role(array['Admin']) or employee_id = ems_private.actor_employee_id()
);
create policy ems_ec_write on public.ems_employee_confidential for all to authenticated using (
  ems_private.has_role(array['Admin'])
) with check (
  ems_private.has_role(array['Admin'])
);

-- ============================================================================
-- 2. RECRUITMENT & INTERNSHIPS
-- ============================================================================
create table if not exists public.ems_job_openings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 160),
  department text not null,
  employment_type text not null default 'Full-time' check (employment_type in ('Full-time','Part-time','Contract','Intern')),
  location text not null default 'Remote / Hybrid',
  description text not null default '',
  openings_count integer not null default 1 check (openings_count between 1 and 50),
  status text not null default 'Open' check (status in ('Draft','Open','On Hold','Closed')),
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_candidates (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.ems_job_openings(id) on delete set null,
  full_name text not null check (length(trim(full_name)) between 2 and 160),
  email text not null,
  phone text not null default '',
  source text not null default 'Direct',
  stage text not null default 'Applied' check (stage in ('Applied','Screening','Interview','Evaluation','Shortlisted','Offer Pending','Offer Approved','Hired','Rejected','Withdrawn')),
  evaluation_score numeric(4,2) check (evaluation_score is null or evaluation_score between 0 and 10),
  notes text not null default '',
  offer_approved_by text,
  offer_approved_at timestamptz,
  converted_employee_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_interviews (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.ems_candidates(id) on delete cascade,
  round_name text not null,
  interviewer_id text references public.ems_people(employee_id) on delete set null,
  scheduled_at timestamptz not null,
  meeting_link text,
  feedback text not null default '',
  rating numeric(3,1) check (rating is null or rating between 1 and 5),
  status text not null default 'Scheduled' check (status in ('Scheduled','Completed','Cancelled','No Show')),
  created_at timestamptz not null default now()
);

create table if not exists public.ems_internships (
  id uuid primary key default gen_random_uuid(),
  employee_id text references public.ems_people(employee_id) on delete set null,
  intern_name text not null,
  intern_email text not null,
  program text not null,
  mentor_id text references public.ems_people(employee_id) on delete set null,
  start_date date not null,
  end_date date not null,
  stipend_note text not null default '',
  status text not null default 'Active' check (status in ('Applied','Active','Completed','Extended','Cancelled')),
  evaluation_summary text not null default '',
  certificate_ref text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.ems_intern_progress_logs (
  id uuid primary key default gen_random_uuid(),
  internship_id uuid not null references public.ems_internships(id) on delete cascade,
  week_number integer not null check (week_number between 1 and 104),
  summary text not null,
  mentor_feedback text not null default '',
  logged_by text not null,
  created_at timestamptz not null default now()
);

alter table public.ems_job_openings enable row level security;
alter table public.ems_candidates enable row level security;
alter table public.ems_interviews enable row level security;
alter table public.ems_internships enable row level security;
alter table public.ems_intern_progress_logs enable row level security;
revoke all on public.ems_job_openings, public.ems_candidates, public.ems_interviews, public.ems_internships, public.ems_intern_progress_logs from public, anon, authenticated;
grant select, insert, update, delete on public.ems_job_openings, public.ems_candidates, public.ems_interviews, public.ems_internships, public.ems_intern_progress_logs to authenticated, service_role;

create policy ems_jobs_read on public.ems_job_openings for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager']));
create policy ems_jobs_write on public.ems_job_openings for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_cand_rw on public.ems_candidates for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_intv_read on public.ems_interviews for select to authenticated using (ems_private.has_role(array['Admin','HR']) or interviewer_id = ems_private.actor_employee_id());
create policy ems_intv_write on public.ems_interviews for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_intern_read on public.ems_internships for select to authenticated using (ems_private.has_role(array['Admin','HR']) or mentor_id = ems_private.actor_employee_id() or employee_id = ems_private.actor_employee_id());
create policy ems_intern_write on public.ems_internships for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_ilog_rw on public.ems_intern_progress_logs for all to authenticated using (exists(select 1 from public.ems_internships i where i.id = internship_id));

-- ============================================================================
-- 3. OFFBOARDING
-- ============================================================================
create table if not exists public.ems_resignations (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  reason text not null check (length(trim(reason)) between 5 and 2000),
  resignation_date date not null default current_date,
  last_working_date date,
  notice_days integer not null default 30 check (notice_days between 0 and 180),
  status text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Withdrawn','Completed')),
  reviewed_by text,
  reviewed_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_offboarding_clearances (
  id uuid primary key default gen_random_uuid(),
  resignation_id uuid not null references public.ems_resignations(id) on delete cascade,
  item text not null check (length(trim(item)) between 2 and 160),
  department text not null default 'HR',
  cleared boolean not null default false,
  cleared_by text,
  cleared_at timestamptz,
  note text not null default ''
);

alter table public.ems_resignations enable row level security;
alter table public.ems_offboarding_clearances enable row level security;
revoke all on public.ems_resignations, public.ems_offboarding_clearances from public, anon, authenticated;
grant select, insert, update on public.ems_resignations, public.ems_offboarding_clearances to authenticated, service_role;

create policy ems_resig_read on public.ems_resignations for select to authenticated using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id());
create policy ems_resig_insert on public.ems_resignations for insert to authenticated with check (employee_id = ems_private.actor_employee_id() and status = 'Pending');
create policy ems_resig_update on public.ems_resignations for update to authenticated using (ems_private.has_role(array['Admin','HR']) or (employee_id = ems_private.actor_employee_id() and status = 'Pending'));
create policy ems_clear_rw on public.ems_offboarding_clearances for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));

-- ============================================================================
-- 4. OFFICIAL DOCUMENTS REGISTRY & MINIMAL-DISCLOSURE QR VERIFICATION
-- ============================================================================
create table if not exists public.ems_document_registry (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^TBH-[A-Z0-9-]{4,40}$'),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  kind text not null,
  title text not null,
  status text not null default 'Issued' check (status in ('Draft','Pending approval','Issued','Revoked')),
  version integer not null default 1 check (version >= 1),
  issued_date date not null default current_date,
  approved_by text,
  revoked_reason text,
  created_at timestamptz not null default now()
);
alter table public.ems_document_registry enable row level security;
revoke all on public.ems_document_registry from public, anon, authenticated;
grant select, insert, update on public.ems_document_registry to authenticated, service_role;
create policy ems_dreg_read on public.ems_document_registry for select to authenticated using (
  ems_private.has_role(array['Admin','HR']) or (employee_id = ems_private.actor_employee_id() and status = 'Issued')
);
create policy ems_dreg_write on public.ems_document_registry for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));

-- Minimal disclosure verification RPC (called server-side by /api/documents/verify)
create or replace function public.ems_verify_document_qr(p_reference text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when exists(select 1 from public.ems_document_registry r where r.reference = upper(trim(p_reference)) and r.status in ('Issued','Revoked')) then
      (select jsonb_build_object(
        'found', true,
        'reference', r.reference,
        'kind', r.kind,
        'status', r.status,
        'issuedDate', r.issued_date,
        'company', 'TechbyHIT Private Limited'
      ) from public.ems_document_registry r where r.reference = upper(trim(p_reference)) limit 1)
    else jsonb_build_object('found', false)
  end
$$;
revoke all on function public.ems_verify_document_qr(text) from public, anon, authenticated;
grant execute on function public.ems_verify_document_qr(text) to service_role;

-- ============================================================================
-- 5. PERFORMANCE MANAGEMENT (Human-Reviewed Only — No Auto Deductions!)
-- ============================================================================
create table if not exists public.ems_goals (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  title text not null check (length(trim(title)) between 2 and 180),
  kpi_metric text not null default '',
  target_value text not null default '',
  current_progress integer not null default 0 check (current_progress between 0 and 100),
  cycle text not null default 'Annual',
  due_date date,
  status text not null default 'Active' check (status in ('Active','Completed','Deferred','Cancelled')),
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_performance_reviews (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  reviewer_id text references public.ems_people(employee_id) on delete set null,
  review_cycle text not null check (review_cycle in ('Monthly','Quarterly','Annual')),
  period_label text not null,
  self_assessment text not null default '',
  manager_feedback text not null default '',
  rating numeric(3,1) check (rating is null or rating between 1 and 5),
  training_recommendations text not null default '',
  improvement_plan text not null default '',
  status text not null default 'Draft' check (status in ('Draft','Self Assessment','Manager Review','HR Review','Completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_warnings (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  issued_by_email text not null,
  subject text not null check (length(trim(subject)) between 3 and 180),
  details text not null,
  severity text not null default 'Advisory' check (severity in ('Advisory','Formal','Final')),
  employee_response text not null default '',
  appeal_requested boolean not null default false,
  resolution_status text not null default 'Open' check (resolution_status in ('Open','Acknowledged','Under Appeal','Resolved')),
  resolution_note text not null default '',
  resolved_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_recognitions (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  given_by_email text not null,
  badge_title text not null check (length(trim(badge_title)) between 2 and 100),
  message text not null,
  created_at timestamptz not null default now()
);

alter table public.ems_goals enable row level security;
alter table public.ems_performance_reviews enable row level security;
alter table public.ems_warnings enable row level security;
alter table public.ems_recognitions enable row level security;
revoke all on public.ems_goals, public.ems_performance_reviews, public.ems_warnings, public.ems_recognitions from public, anon, authenticated;
grant select, insert, update on public.ems_goals, public.ems_performance_reviews, public.ems_warnings, public.ems_recognitions to authenticated, service_role;

create policy ems_goals_rw on public.ems_goals for all to authenticated using (
  ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id() or ems_private.is_manager_of(employee_id)
);
create policy ems_pr_rw on public.ems_performance_reviews for all to authenticated using (
  ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id() or ems_private.is_manager_of(employee_id)
);
create policy ems_warn_read on public.ems_warnings for select to authenticated using (
  ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id()
);
create policy ems_warn_insert on public.ems_warnings for insert to authenticated with check (ems_private.has_role(array['Admin','HR']));
create policy ems_warn_update on public.ems_warnings for update to authenticated using (
  ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id()
);
create policy ems_rec_read on public.ems_recognitions for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_rec_insert on public.ems_recognitions for insert to authenticated with check (ems_private.has_role(array['Admin','HR','Manager']));

-- ============================================================================
-- 6. ASSET ASSIGNMENT HISTORY & COMPENSATION ADJUSTMENTS
-- ============================================================================
create table if not exists public.ems_asset_assignments (
  id uuid primary key default gen_random_uuid(),
  asset_ref text not null,
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  assigned_date date not null default current_date,
  returned_date date,
  condition_on_issue text not null default 'Good',
  condition_on_return text,
  acknowledged_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.ems_compensation_adjustments (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  effective_date date not null,
  adjustment_type text not null check (adjustment_type in ('Revision','Bonus','Reimbursement','Allowance')),
  amount_inr numeric(12,2) not null check (amount_inr >= 0),
  summary text not null,
  status text not null default 'Approved' check (status in ('Draft','Approved','Revoked')),
  approved_by text,
  created_at timestamptz not null default now()
);

alter table public.ems_asset_assignments enable row level security;
alter table public.ems_compensation_adjustments enable row level security;
revoke all on public.ems_asset_assignments, public.ems_compensation_adjustments from public, anon, authenticated;
grant select, insert, update on public.ems_asset_assignments, public.ems_compensation_adjustments to authenticated, service_role;

create policy ems_aa_read on public.ems_asset_assignments for select to authenticated using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id());
create policy ems_aa_write on public.ems_asset_assignments for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));
create policy ems_comp_read on public.ems_compensation_adjustments for select to authenticated using (ems_private.has_role(array['Admin']) or (employee_id = ems_private.actor_employee_id() and status = 'Approved'));
create policy ems_comp_write on public.ems_compensation_adjustments for all to authenticated using (ems_private.has_role(array['Admin'])) with check (ems_private.has_role(array['Admin']));

commit;
