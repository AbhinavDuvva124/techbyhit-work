-- TechbyHIT One EMS: Enterprise Core Platform Migration
-- Additive, versioned, backward-compatible. Never modifies historical migrations or workspace_state.
begin;

-- Helper: returns true if caller is an active actor with one of the specified roles.
create or replace function ems_private.has_role(p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from ems_private.actor() a where a.role = any(p_roles))
$$;
revoke all on function ems_private.has_role(text[]) from public, anon, authenticated;
grant execute on function ems_private.has_role(text[]) to authenticated;

-- Helper: returns current actor's employee_id (nullable for unlinked admin).
create or replace function ems_private.actor_employee_id() returns text
language sql stable security definer set search_path = '' as $$
  select a.employee_id from ems_private.actor() a limit 1
$$;
revoke all on function ems_private.actor_employee_id() from public, anon, authenticated;
grant execute on function ems_private.actor_employee_id() to authenticated;

-- Helper: returns true if caller is manager of target employee (direct report).
create or replace function ems_private.is_manager_of(target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from ems_private.actor() a
    join public.ems_people p on p.employee_id = target and p.manager_id = a.employee_id
    where a.role = 'Manager'
  )
$$;
revoke all on function ems_private.is_manager_of(text) from public, anon, authenticated;
grant execute on function ems_private.is_manager_of(text) to authenticated;

-- ============================================================================
-- 1. ATTENDANCE ENHANCEMENTS (Shifts, Holidays, Corrections, Summaries)
-- ============================================================================
create table if not exists public.ems_shifts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 80),
  start_time time not null,
  end_time time not null,
  grace_minutes integer not null default 15 check (grace_minutes between 0 and 120),
  break_minutes integer not null default 60 check (break_minutes between 0 and 180),
  weekly_off_days integer[] not null default array[0], -- 0=Sunday .. 6=Saturday
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_employee_shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  shift_id uuid not null references public.ems_shifts(id) on delete restrict,
  effective_from date not null,
  effective_to date,
  assigned_by text not null,
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
create index if not exists ems_employee_shifts_emp_idx on public.ems_employee_shifts(employee_id, effective_from desc);

create table if not exists public.ems_attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  session_id uuid references public.ems_attendance_sessions(id) on delete set null,
  correction_date date not null,
  request_type text not null check (request_type in ('missing_checkout','time_correction','mode_change','missed_checkin')),
  requested_started_at timestamptz,
  requested_ended_at timestamptz,
  requested_mode text check (requested_mode is null or requested_mode in ('Office','Remote','Hybrid')),
  reason text not null check (length(trim(reason)) between 5 and 1000),
  status text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Cancelled')),
  reviewed_by text,
  reviewed_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requested_ended_at is null or requested_started_at is null or requested_ended_at >= requested_started_at)
);
create index if not exists ems_att_corr_emp_idx on public.ems_attendance_corrections(employee_id, created_at desc);
create index if not exists ems_att_corr_status_idx on public.ems_attendance_corrections(status, created_at desc);

alter table public.ems_shifts enable row level security;
alter table public.ems_employee_shifts enable row level security;
alter table public.ems_attendance_corrections enable row level security;

revoke all on public.ems_shifts, public.ems_employee_shifts, public.ems_attendance_corrections from public, anon, authenticated;
grant select on public.ems_shifts, public.ems_employee_shifts, public.ems_attendance_corrections to authenticated;
grant insert, update, delete on public.ems_shifts, public.ems_employee_shifts to authenticated;
grant insert, update on public.ems_attendance_corrections to authenticated;
grant select, insert, update, delete on public.ems_shifts, public.ems_employee_shifts, public.ems_attendance_corrections to service_role;

create policy ems_shifts_read on public.ems_shifts for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_shifts_manage on public.ems_shifts for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));

create policy ems_emp_shifts_read on public.ems_employee_shifts for select to authenticated
  using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id() or ems_private.is_manager_of(employee_id));
create policy ems_emp_shifts_manage on public.ems_employee_shifts for all to authenticated
  using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));

create policy ems_att_corr_read on public.ems_attendance_corrections for select to authenticated
  using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id() or ems_private.is_manager_of(employee_id));
create policy ems_att_corr_insert on public.ems_attendance_corrections for insert to authenticated
  with check (employee_id = ems_private.actor_employee_id() and status = 'Pending');
create policy ems_att_corr_update on public.ems_attendance_corrections for update to authenticated
  using (ems_private.has_role(array['Admin','HR']) or (employee_id = ems_private.actor_employee_id() and status = 'Pending'))
  with check (ems_private.has_role(array['Admin','HR']) or (employee_id = ems_private.actor_employee_id() and status = 'Cancelled'));

-- Atomic attendance correction decision RPC
create or replace function public.ems_review_attendance_correction(
  p_id uuid,
  p_decision text,
  p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor record; v_req public.ems_attendance_corrections%ROWTYPE; v_ts timestamptz := pg_catalog.clock_timestamp();
begin
  select * into v_actor from ems_private.actor();
  if not found or v_actor.role not in ('Admin','HR') then
    raise exception using errcode = '42501', message = 'HR or Administrator permission required';
  end if;
  if p_decision not in ('Approved','Rejected') then
    raise exception using errcode = '22023', message = 'Invalid decision';
  end if;
  select * into v_req from public.ems_attendance_corrections where id = p_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'Correction request not found';
  end if;
  if v_req.status <> 'Pending' then
    raise exception using errcode = '22023', message = 'Correction request already decided';
  end if;
  if v_actor.employee_id = v_req.employee_id and v_actor.role <> 'Admin' then
    raise exception using errcode = '42501', message = 'You cannot approve your own attendance correction';
  end if;
  update public.ems_attendance_corrections
     set status = p_decision, reviewed_by = v_actor.email, reviewed_at = v_ts, decision_note = p_note, updated_at = v_ts
   where id = p_id;
  if p_decision = 'Approved' and v_req.session_id is not null then
    update public.ems_attendance_sessions
       set started_at = coalesce(v_req.requested_started_at, started_at),
           ended_at = coalesce(v_req.requested_ended_at, ended_at),
           work_mode = case when v_req.requested_mode in ('Office','Remote') then v_req.requested_mode else work_mode end
     where id = v_req.session_id and employee_id = v_req.employee_id;
  end if;
  insert into public.workspace_audit(id, actor, action, time)
  values (pg_catalog.gen_random_uuid()::text, v_actor.email, 'Attendance correction ' || p_decision || ' (' || v_req.employee_id || ')', v_ts);
  return jsonb_build_object('ok', true, 'id', p_id, 'status', p_decision);
end $$;
revoke all on function public.ems_review_attendance_correction(uuid, text, text) from public, anon, authenticated;
grant execute on function public.ems_review_attendance_correction(uuid, text, text) to authenticated;

-- Seed default general shift idempotently (no employee rows seeded)
insert into public.ems_shifts(name, start_time, end_time, grace_minutes, break_minutes, weekly_off_days, is_default)
values ('General Shift (IST)', '09:30', '18:30', 15, 60, array[0], true)
on conflict (name) do nothing;

-- ============================================================================
-- 2. ADVANCED PROJECTS & TASKS
-- ============================================================================
create table if not exists public.ems_projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{3,24}$'),
  name text not null check (length(trim(name)) between 2 and 160),
  description text not null default '',
  owner_id text not null references public.ems_people(employee_id) on delete restrict,
  client_ref text,
  start_date date,
  deadline date,
  status text not null default 'Active' check (status in ('Planning','Active','On Hold','Completed','Cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (deadline is null or start_date is null or deadline >= start_date)
);

create table if not exists public.ems_project_members (
  project_id uuid not null references public.ems_projects(id) on delete cascade,
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  member_role text not null default 'Member' check (member_role in ('Lead','Member','Reviewer','Observer')),
  added_at timestamptz not null default now(),
  primary key (project_id, employee_id)
);

create table if not exists public.ems_project_milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.ems_projects(id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 160),
  due_date date,
  status text not null default 'Open' check (status in ('Open','In Progress','Completed','Missed')),
  created_at timestamptz not null default now()
);

create table if not exists public.ems_tasks (
  id uuid primary key default gen_random_uuid(),
  task_code text not null unique check (task_code ~ '^[A-Z0-9-]{3,32}$'),
  project_id uuid references public.ems_projects(id) on delete set null,
  milestone_id uuid references public.ems_project_milestones(id) on delete set null,
  title text not null check (length(trim(title)) between 2 and 200),
  description text not null default '',
  assignee_id text not null references public.ems_people(employee_id) on delete restrict,
  reviewer_id text references public.ems_people(employee_id) on delete set null,
  priority text not null default 'Medium' check (priority in ('Low','Medium','High','Critical')),
  status text not null default 'To Do' check (status in ('To Do','In Progress','Under Review','Approved','Completed','On Hold','Changes Requested','Cancelled')),
  due_date date,
  estimated_minutes integer not null default 0 check (estimated_minutes >= 0 and estimated_minutes <= 100000),
  logged_minutes integer not null default 0 check (logged_minutes >= 0 and logged_minutes <= 500000),
  recurrence_rule text check (recurrence_rule is null or recurrence_rule in ('daily','weekly','biweekly','monthly')),
  parent_task_id uuid references public.ems_tasks(id) on delete cascade,
  depends_on_task_id uuid references public.ems_tasks(id) on delete set null,
  review_note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists ems_tasks_assignee_idx on public.ems_tasks(assignee_id, status);
create index if not exists ems_tasks_project_idx on public.ems_tasks(project_id, status);
create index if not exists ems_tasks_due_idx on public.ems_tasks(due_date) where status not in ('Completed','Cancelled');

create table if not exists public.ems_task_checklists (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ems_tasks(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 240),
  done boolean not null default false,
  position integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ems_tasks(id) on delete cascade,
  author_email text not null,
  author_employee_id text,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table if not exists public.ems_task_time_logs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ems_tasks(id) on delete cascade,
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  minutes integer not null check (minutes between 1 and 1440),
  work_date date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.ems_task_extensions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ems_tasks(id) on delete cascade,
  requested_by text not null references public.ems_people(employee_id) on delete restrict,
  requested_due_date date not null,
  reason text not null check (length(trim(reason)) between 5 and 1000),
  status text not null default 'Pending' check (status in ('Pending','Approved','Rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_task_activity (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.ems_tasks(id) on delete cascade,
  actor_email text not null,
  action text not null,
  created_at timestamptz not null default now()
);

alter table public.ems_projects enable row level security;
alter table public.ems_project_members enable row level security;
alter table public.ems_project_milestones enable row level security;
alter table public.ems_tasks enable row level security;
alter table public.ems_task_checklists enable row level security;
alter table public.ems_task_comments enable row level security;
alter table public.ems_task_time_logs enable row level security;
alter table public.ems_task_extensions enable row level security;
alter table public.ems_task_activity enable row level security;

revoke all on public.ems_projects, public.ems_project_members, public.ems_project_milestones,
  public.ems_tasks, public.ems_task_checklists, public.ems_task_comments,
  public.ems_task_time_logs, public.ems_task_extensions, public.ems_task_activity from public, anon, authenticated;
grant select, insert, update, delete on public.ems_projects, public.ems_project_members, public.ems_project_milestones,
  public.ems_tasks, public.ems_task_checklists, public.ems_task_comments,
  public.ems_task_time_logs, public.ems_task_extensions, public.ems_task_activity to authenticated, service_role;

create policy ems_projects_read on public.ems_projects for select to authenticated using (
  ems_private.has_role(array['Admin','Manager']) or owner_id = ems_private.actor_employee_id()
  or exists(select 1 from public.ems_project_members pm where pm.project_id = id and pm.employee_id = ems_private.actor_employee_id())
);
create policy ems_projects_write on public.ems_projects for all to authenticated
  using (ems_private.has_role(array['Admin','Manager'])) with check (ems_private.has_role(array['Admin','Manager']));

create or replace function ems_private.can_access_meeting(p_meeting_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.ems_meetings m
    where m.id = p_meeting_id and (
      ems_private.has_role(array['Admin'])
      or m.visibility = 'Company'
      or m.organizer_id = ems_private.actor_employee_id()
      or exists(select 1 from public.ems_meeting_participants mp where mp.meeting_id = m.id and mp.employee_id = ems_private.actor_employee_id())
    )
  )
$$;
revoke all on function ems_private.can_access_meeting(uuid) from public, anon, authenticated;
grant execute on function ems_private.can_access_meeting(uuid) to authenticated;

create or replace function ems_private.is_conversation_member(p_conv_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.ems_conversation_members cm
    where cm.conversation_id = p_conv_id
      and cm.member_email = (select a.email from ems_private.actor() a limit 1)
  )
$$;
revoke all on function ems_private.is_conversation_member(uuid) from public, anon, authenticated;
grant execute on function ems_private.is_conversation_member(uuid) to authenticated;

create or replace function ems_private.is_conversation_creator(p_conv_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.ems_conversations c
    where c.id = p_conv_id
      and c.created_by_email = (select a.email from ems_private.actor() a limit 1)
  )
$$;
revoke all on function ems_private.is_conversation_creator(uuid) from public, anon, authenticated;
grant execute on function ems_private.is_conversation_creator(uuid) to authenticated;

create or replace function ems_private.is_note_owner(p_note_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.ems_notes n
    where n.id = p_note_id
      and n.owner_email = (select a.email from ems_private.actor() a limit 1)
  )
$$;
revoke all on function ems_private.is_note_owner(uuid) from public, anon, authenticated;
grant execute on function ems_private.is_note_owner(uuid) to authenticated;

create or replace function ems_private.is_note_shared_with_me(p_note_id uuid, p_require_edit boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.ems_note_shares s
    where s.note_id = p_note_id
      and s.shared_with_email = (select a.email from ems_private.actor() a limit 1)
      and (not p_require_edit or s.permission = 'edit')
  )
$$;
revoke all on function ems_private.is_note_shared_with_me(uuid, boolean) from public, anon, authenticated;
grant execute on function ems_private.is_note_shared_with_me(uuid, boolean) to authenticated;

create policy ems_pm_read on public.ems_project_members for select to authenticated using (
  exists(select 1 from public.ems_projects p where p.id = project_id)
);
create policy ems_pm_write on public.ems_project_members for all to authenticated
  using (ems_private.has_role(array['Admin','Manager'])) with check (ems_private.has_role(array['Admin','Manager']));

create policy ems_milestones_read on public.ems_project_milestones for select to authenticated using (
  exists(select 1 from public.ems_projects p where p.id = project_id)
);
create policy ems_milestones_write on public.ems_project_milestones for all to authenticated
  using (ems_private.has_role(array['Admin','Manager'])) with check (ems_private.has_role(array['Admin','Manager']));

create policy ems_tasks_read on public.ems_tasks for select to authenticated using (
  ems_private.has_role(array['Admin','Manager']) or assignee_id = ems_private.actor_employee_id() or reviewer_id = ems_private.actor_employee_id()
);
create policy ems_tasks_insert on public.ems_tasks for insert to authenticated with check (ems_private.has_role(array['Admin','Manager']));
create policy ems_tasks_update on public.ems_tasks for update to authenticated
  using (ems_private.has_role(array['Admin','Manager']) or assignee_id = ems_private.actor_employee_id() or reviewer_id = ems_private.actor_employee_id())
  with check (ems_private.has_role(array['Admin','Manager']) or assignee_id = ems_private.actor_employee_id() or reviewer_id = ems_private.actor_employee_id());
create policy ems_tasks_delete on public.ems_tasks for delete to authenticated using (ems_private.has_role(array['Admin','Manager']));

create policy ems_task_sub_read on public.ems_task_checklists for select to authenticated using (exists(select 1 from public.ems_tasks t where t.id = task_id));
create policy ems_task_sub_write on public.ems_task_checklists for all to authenticated using (exists(select 1 from public.ems_tasks t where t.id = task_id)) with check (exists(select 1 from public.ems_tasks t where t.id = task_id));
create policy ems_task_cmt_read on public.ems_task_comments for select to authenticated using (exists(select 1 from public.ems_tasks t where t.id = task_id));
create policy ems_task_cmt_write on public.ems_task_comments for insert to authenticated with check (exists(select 1 from public.ems_tasks t where t.id = task_id));
create policy ems_task_time_read on public.ems_task_time_logs for select to authenticated using (exists(select 1 from public.ems_tasks t where t.id = task_id));
create policy ems_task_time_insert on public.ems_task_time_logs for insert to authenticated with check (employee_id = ems_private.actor_employee_id());
create policy ems_task_ext_read on public.ems_task_extensions for select to authenticated using (exists(select 1 from public.ems_tasks t where t.id = task_id));
create policy ems_task_ext_insert on public.ems_task_extensions for insert to authenticated with check (requested_by = ems_private.actor_employee_id());
create policy ems_task_ext_update on public.ems_task_extensions for update to authenticated using (ems_private.has_role(array['Admin','Manager'])) with check (ems_private.has_role(array['Admin','Manager']));
create policy ems_task_act_read on public.ems_task_activity for select to authenticated using (exists(select 1 from public.ems_tasks t where t.id = task_id));
create policy ems_task_act_insert on public.ems_task_activity for insert to authenticated with check (exists(select 1 from public.ems_tasks t where t.id = task_id));

-- ============================================================================
-- 3. ADVANCED LEAVE MANAGEMENT (Policies, Balances, Ledger, Overlap Guard)
-- ============================================================================
create table if not exists public.ems_leave_policies (
  id uuid primary key default gen_random_uuid(),
  leave_type text not null unique check (leave_type in ('Casual Leave','Sick Leave','Earned Leave','Paid Leave','Unpaid Leave','Emergency Leave','Compensatory Leave','Special Leave')),
  annual_days numeric(5,2) not null default 0 check (annual_days >= 0 and annual_days <= 365),
  monthly_accrual numeric(5,2) not null default 0 check (monthly_accrual >= 0 and monthly_accrual <= 31),
  carry_forward_limit numeric(5,2) not null default 0 check (carry_forward_limit >= 0 and carry_forward_limit <= 365),
  allow_half_day boolean not null default true,
  requires_document_after_days integer check (requires_document_after_days is null or requires_document_after_days >= 1),
  requires_hr_approval boolean not null default true,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.ems_leave_balances (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  leave_type text not null references public.ems_leave_policies(leave_type) on delete restrict,
  year integer not null check (year between 2020 and 2100),
  allocated_days numeric(5,2) not null default 0 check (allocated_days >= 0),
  carried_forward_days numeric(5,2) not null default 0 check (carried_forward_days >= 0),
  used_days numeric(5,2) not null default 0 check (used_days >= 0),
  pending_days numeric(5,2) not null default 0 check (pending_days >= 0),
  updated_at timestamptz not null default now(),
  unique (employee_id, leave_type, year)
);

create table if not exists public.ems_leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  leave_type text not null references public.ems_leave_policies(leave_type) on delete restrict,
  from_date date not null,
  to_date date not null,
  day_part text not null default 'Full Day' check (day_part in ('Full Day','First Half','Second Half')),
  total_days numeric(5,2) not null check (total_days > 0 and total_days <= 365),
  reason text not null check (length(trim(reason)) between 3 and 2000),
  status text not null default 'Pending Manager' check (status in ('Pending Manager','Pending HR','Approved','Rejected','Cancelled')),
  manager_reviewed_by text,
  manager_reviewed_at timestamptz,
  hr_reviewed_by text,
  hr_reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists ems_leave_req_emp_idx on public.ems_leave_requests(employee_id, from_date desc);
create index if not exists ems_leave_req_status_idx on public.ems_leave_requests(status, created_at desc);

create table if not exists public.ems_leave_balance_ledger (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  leave_type text not null,
  year integer not null,
  delta_days numeric(5,2) not null,
  entry_kind text not null check (entry_kind in ('allocation','accrual','carry_forward','approved_leave','cancellation','adjustment')),
  reference_id uuid,
  note text not null default '',
  actor_email text not null,
  created_at timestamptz not null default now()
);

alter table public.ems_leave_policies enable row level security;
alter table public.ems_leave_balances enable row level security;
alter table public.ems_leave_requests enable row level security;
alter table public.ems_leave_balance_ledger enable row level security;

revoke all on public.ems_leave_policies, public.ems_leave_balances, public.ems_leave_requests, public.ems_leave_balance_ledger from public, anon, authenticated;
grant select on public.ems_leave_policies, public.ems_leave_balances, public.ems_leave_requests, public.ems_leave_balance_ledger to authenticated;
grant insert, update on public.ems_leave_policies, public.ems_leave_balances, public.ems_leave_requests to authenticated;
grant select, insert, update, delete on public.ems_leave_policies, public.ems_leave_balances, public.ems_leave_requests, public.ems_leave_balance_ledger to service_role;

create policy ems_lp_read on public.ems_leave_policies for select to authenticated using (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_lp_write on public.ems_leave_policies for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_lb_read on public.ems_leave_balances for select to authenticated using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id() or ems_private.is_manager_of(employee_id));
create policy ems_lb_write on public.ems_leave_balances for all to authenticated using (ems_private.has_role(array['Admin','HR'])) with check (ems_private.has_role(array['Admin','HR']));
create policy ems_lr_read on public.ems_leave_requests for select to authenticated using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id() or ems_private.is_manager_of(employee_id));
create policy ems_lr_insert on public.ems_leave_requests for insert to authenticated with check (employee_id = ems_private.actor_employee_id() and status in ('Pending Manager','Pending HR'));
create policy ems_lr_update on public.ems_leave_requests for update to authenticated
  using (ems_private.has_role(array['Admin','HR']) or ems_private.is_manager_of(employee_id) or (employee_id = ems_private.actor_employee_id() and status in ('Pending Manager','Pending HR')))
  with check (ems_private.has_role(array['Admin','HR']) or ems_private.is_manager_of(employee_id) or (employee_id = ems_private.actor_employee_id() and status = 'Cancelled'));
create policy ems_lbl_read on public.ems_leave_balance_ledger for select to authenticated using (ems_private.has_role(array['Admin','HR']) or employee_id = ems_private.actor_employee_id());

-- Atomic leave decision RPC preventing double-approval & balance inconsistencies
create or replace function public.ems_decide_leave_request(
  p_id uuid,
  p_decision text,
  p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor record;
  v_req public.ems_leave_requests%ROWTYPE;
  v_pol public.ems_leave_policies%ROWTYPE;
  v_ts timestamptz := pg_catalog.clock_timestamp();
  v_year integer;
  v_next_status text;
  v_avail numeric(5,2);
begin
  select * into v_actor from ems_private.actor();
  if not found then raise exception using errcode = '42501', message = 'Workspace access required'; end if;
  if p_decision not in ('Approved','Rejected','Cancelled') then raise exception using errcode = '22023', message = 'Invalid decision'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text, 44109));
  select * into v_req from public.ems_leave_requests where id = p_id for update;
  if not found then raise exception using errcode = '22023', message = 'Leave request not found'; end if;
  select * into v_pol from public.ems_leave_policies where leave_type = v_req.leave_type;
  v_year := extract(year from v_req.from_date)::integer;

  if p_decision = 'Cancelled' then
    if v_req.employee_id <> v_actor.employee_id and v_actor.role not in ('Admin','HR') then
      raise exception using errcode = '42501', message = 'Only requester or HR/Admin may cancel';
    end if;
    if v_req.status not in ('Pending Manager','Pending HR','Approved') then
      raise exception using errcode = '22023', message = 'Request cannot be cancelled';
    end if;
    if v_req.status = 'Approved' then
      update public.ems_leave_balances set used_days = greatest(0, used_days - v_req.total_days), updated_at = v_ts
       where employee_id = v_req.employee_id and leave_type = v_req.leave_type and year = v_year;
      insert into public.ems_leave_balance_ledger(employee_id, leave_type, year, delta_days, entry_kind, reference_id, note, actor_email)
      values (v_req.employee_id, v_req.leave_type, v_year, v_req.total_days, 'cancellation', v_req.id, 'Cancelled approved leave', v_actor.email);
    end if;
    update public.ems_leave_requests set status = 'Cancelled', updated_at = v_ts where id = p_id;
    return jsonb_build_object('ok', true, 'status', 'Cancelled');
  end if;

  if v_req.employee_id = v_actor.employee_id and v_actor.role <> 'Admin' then
    raise exception using errcode = '42501', message = 'You cannot approve your own leave request';
  end if;

  if p_decision = 'Rejected' then
    if v_actor.role not in ('Admin','HR') and not ems_private.is_manager_of(v_req.employee_id) then
      raise exception using errcode = '42501', message = 'Approval permission required';
    end if;
    if v_req.status not in ('Pending Manager','Pending HR') then
      raise exception using errcode = '22023', message = 'Leave request already finalized';
    end if;
    update public.ems_leave_requests set status = 'Rejected', rejection_reason = p_reason, hr_reviewed_by = case when v_actor.role in ('Admin','HR') then v_actor.email else hr_reviewed_by end, manager_reviewed_by = case when v_actor.role = 'Manager' then v_actor.email else manager_reviewed_by end, updated_at = v_ts where id = p_id;
    return jsonb_build_object('ok', true, 'status', 'Rejected');
  end if;

  -- Approve transition
  if v_req.status = 'Pending Manager' then
    if v_actor.role = 'Manager' and ems_private.is_manager_of(v_req.employee_id) then
      v_next_status := case when coalesce(v_pol.requires_hr_approval, true) then 'Pending HR' else 'Approved' end;
      update public.ems_leave_requests set status = v_next_status, manager_reviewed_by = v_actor.email, manager_reviewed_at = v_ts, updated_at = v_ts where id = p_id;
    elsif v_actor.role in ('Admin','HR') then
      v_next_status := 'Approved';
      update public.ems_leave_requests set status = 'Approved', hr_reviewed_by = v_actor.email, hr_reviewed_at = v_ts, updated_at = v_ts where id = p_id;
    else
      raise exception using errcode = '42501', message = 'Approval permission required';
    end if;
  elsif v_req.status = 'Pending HR' then
    if v_actor.role not in ('Admin','HR') then raise exception using errcode = '42501', message = 'HR or Administrator approval required'; end if;
    v_next_status := 'Approved';
    update public.ems_leave_requests set status = 'Approved', hr_reviewed_by = v_actor.email, hr_reviewed_at = v_ts, updated_at = v_ts where id = p_id;
  else
    raise exception using errcode = '22023', message = 'Leave request already finalized';
  end if;

  if v_next_status = 'Approved' then
    if exists (select 1 from public.ems_leave_requests where employee_id = v_req.employee_id and id <> v_req.id and status = 'Approved' and from_date <= v_req.to_date and to_date >= v_req.from_date) then
      raise exception using errcode = '22023', message = 'Overlaps with an existing approved leave';
    end if;
    insert into public.ems_leave_balances(employee_id, leave_type, year, allocated_days)
    values (v_req.employee_id, v_req.leave_type, v_year, coalesce(v_pol.annual_days, 0))
    on conflict (employee_id, leave_type, year) do nothing;
    if v_req.leave_type <> 'Unpaid Leave' then
      select (allocated_days + carried_forward_days - used_days) into v_avail
        from public.ems_leave_balances where employee_id = v_req.employee_id and leave_type = v_req.leave_type and year = v_year for update;
      if v_avail < v_req.total_days then
        raise exception using errcode = '22023', message = 'Insufficient leave balance';
      end if;
    end if;
    update public.ems_leave_balances set used_days = used_days + v_req.total_days, updated_at = v_ts
     where employee_id = v_req.employee_id and leave_type = v_req.leave_type and year = v_year;
    insert into public.ems_leave_balance_ledger(employee_id, leave_type, year, delta_days, entry_kind, reference_id, note, actor_email)
    values (v_req.employee_id, v_req.leave_type, v_year, -v_req.total_days, 'approved_leave', v_req.id, 'Approved leave deduction', v_actor.email);
  end if;
  insert into public.workspace_audit(id, actor, action, time)
  values (pg_catalog.gen_random_uuid()::text, v_actor.email, 'Leave ' || v_next_status || ' (' || v_req.employee_id || ')', v_ts);
  return jsonb_build_object('ok', true, 'status', v_next_status);
end $$;
revoke all on function public.ems_decide_leave_request(uuid, text, text) from public, anon, authenticated;
grant execute on function public.ems_decide_leave_request(uuid, text, text) to authenticated;

insert into public.ems_leave_policies(leave_type, annual_days, monthly_accrual, carry_forward_limit, requires_hr_approval) values
  ('Casual Leave', 12, 1, 0, true),
  ('Sick Leave', 10, 0.83, 0, true),
  ('Earned Leave', 15, 1.25, 10, true),
  ('Paid Leave', 0, 0, 0, true),
  ('Unpaid Leave', 0, 0, 0, true),
  ('Emergency Leave', 5, 0, 0, true),
  ('Compensatory Leave', 0, 0, 0, true),
  ('Special Leave', 0, 0, 0, true)
on conflict (leave_type) do nothing;

-- ============================================================================
-- 4. MEETINGS & CALENDAR
-- ============================================================================
create table if not exists public.ems_meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 180),
  agenda text not null default '',
  organizer_id text references public.ems_people(employee_id) on delete set null,
  organizer_email text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  meeting_link text,
  location text not null default '',
  recurrence_rule text check (recurrence_rule is null or recurrence_rule in ('daily','weekly','biweekly','monthly')),
  status text not null default 'Scheduled' check (status in ('Scheduled','Completed','Cancelled')),
  notes text not null default '',
  minutes_of_meeting text not null default '',
  visibility text not null default 'Participants' check (visibility in ('Participants','Team','Company')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.ems_meeting_participants (
  meeting_id uuid not null references public.ems_meetings(id) on delete cascade,
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  rsvp text not null default 'Invited' check (rsvp in ('Invited','Accepted','Declined','Tentative')),
  attended boolean not null default false,
  primary key (meeting_id, employee_id)
);

create table if not exists public.ems_meeting_action_items (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.ems_meetings(id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 240),
  owner_id text references public.ems_people(employee_id) on delete set null,
  due_date date,
  completed boolean not null default false,
  linked_task_id uuid references public.ems_tasks(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.ems_meetings enable row level security;
alter table public.ems_meeting_participants enable row level security;
alter table public.ems_meeting_action_items enable row level security;
revoke all on public.ems_meetings, public.ems_meeting_participants, public.ems_meeting_action_items from public, anon, authenticated;
grant select, insert, update, delete on public.ems_meetings, public.ems_meeting_participants, public.ems_meeting_action_items to authenticated, service_role;

create policy ems_meetings_read on public.ems_meetings for select to authenticated using (ems_private.can_access_meeting(id));
create policy ems_meetings_insert on public.ems_meetings for insert to authenticated with check (ems_private.has_role(array['Admin','HR','Manager','Employee']));
create policy ems_meetings_update on public.ems_meetings for update to authenticated using (ems_private.has_role(array['Admin']) or organizer_id = ems_private.actor_employee_id());
create policy ems_mp_read on public.ems_meeting_participants for select to authenticated using (ems_private.can_access_meeting(meeting_id));
create policy ems_mp_write on public.ems_meeting_participants for all to authenticated using (employee_id = ems_private.actor_employee_id() or ems_private.has_role(array['Admin']) or exists(select 1 from public.ems_meetings m where m.id = meeting_id and m.organizer_id = ems_private.actor_employee_id()));
create policy ems_mai_read on public.ems_meeting_action_items for select to authenticated using (ems_private.can_access_meeting(meeting_id));
create policy ems_mai_write on public.ems_meeting_action_items for all to authenticated using (ems_private.can_access_meeting(meeting_id));

-- ============================================================================
-- 5. PERSISTENT PRIVATE NOTIFICATIONS
-- ============================================================================
create table if not exists public.ems_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_email text not null,
  recipient_employee_id text,
  category text not null default 'system' check (category in ('system','attendance','leave','task','meeting','bug','message','document','approval','announcement','performance','recruitment')),
  title text not null check (length(trim(title)) between 1 and 180),
  body text not null default '',
  target_page text,
  target_id text,
  dedupe_key text unique,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ems_notif_recip_idx on public.ems_notifications(recipient_email, created_at desc);

create table if not exists public.ems_notification_preferences (
  user_email text primary key,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  task_reminders boolean not null default true,
  meeting_reminders boolean not null default true,
  leave_updates boolean not null default true,
  message_alerts boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.ems_notifications enable row level security;
alter table public.ems_notification_preferences enable row level security;
revoke all on public.ems_notifications, public.ems_notification_preferences from public, anon, authenticated;
grant select, update on public.ems_notifications to authenticated;
grant select, insert, update on public.ems_notification_preferences to authenticated;
grant select, insert, update, delete on public.ems_notifications, public.ems_notification_preferences to service_role;

create policy ems_notif_self on public.ems_notifications for select to authenticated using (recipient_email = (select a.email from ems_private.actor() a limit 1));
create policy ems_notif_mark_read on public.ems_notifications for update to authenticated using (recipient_email = (select a.email from ems_private.actor() a limit 1)) with check (recipient_email = (select a.email from ems_private.actor() a limit 1));
create policy ems_notif_pref_self on public.ems_notification_preferences for all to authenticated using (user_email = (select a.email from ems_private.actor() a limit 1)) with check (user_email = (select a.email from ems_private.actor() a limit 1));

-- ============================================================================
-- 6. INTERNAL BUG TRACKER
-- ============================================================================
create table if not exists public.ems_bugs (
  id uuid primary key default gen_random_uuid(),
  bug_code text not null unique check (bug_code ~ '^BUG-[A-Z0-9-]{2,24}$'),
  project_id uuid references public.ems_projects(id) on delete set null,
  title text not null check (length(trim(title)) between 3 and 200),
  description text not null default '',
  reproduction_steps text not null default '',
  expected_result text not null default '',
  actual_result text not null default '',
  reporter_id text references public.ems_people(employee_id) on delete set null,
  developer_id text references public.ems_people(employee_id) on delete set null,
  tester_id text references public.ems_people(employee_id) on delete set null,
  severity text not null default 'Medium' check (severity in ('Low','Medium','High','Critical')),
  priority text not null default 'Medium' check (priority in ('Low','Medium','High','Urgent')),
  status text not null default 'Open' check (status in ('Open','Assigned','In Progress','Fixed','Testing','Verified','Closed','Reopened','Rejected')),
  resolution_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ems_bugs_status_idx on public.ems_bugs(status, severity);

create table if not exists public.ems_bug_comments (
  id uuid primary key default gen_random_uuid(),
  bug_id uuid not null references public.ems_bugs(id) on delete cascade,
  author_email text not null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table if not exists public.ems_bug_history (
  id uuid primary key default gen_random_uuid(),
  bug_id uuid not null references public.ems_bugs(id) on delete cascade,
  actor_email text not null,
  from_status text,
  to_status text,
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.ems_bugs enable row level security;
alter table public.ems_bug_comments enable row level security;
alter table public.ems_bug_history enable row level security;
revoke all on public.ems_bugs, public.ems_bug_comments, public.ems_bug_history from public, anon, authenticated;
grant select, insert, update on public.ems_bugs to authenticated;
grant select, insert on public.ems_bug_comments, public.ems_bug_history to authenticated;
grant select, insert, update, delete on public.ems_bugs, public.ems_bug_comments, public.ems_bug_history to service_role;

create policy ems_bugs_read on public.ems_bugs for select to authenticated using (
  ems_private.has_role(array['Admin','Manager']) or reporter_id = ems_private.actor_employee_id() or developer_id = ems_private.actor_employee_id() or tester_id = ems_private.actor_employee_id()
);
create policy ems_bugs_insert on public.ems_bugs for insert to authenticated with check (ems_private.has_role(array['Admin','Manager','Employee','HR']));
create policy ems_bugs_update on public.ems_bugs for update to authenticated using (
  ems_private.has_role(array['Admin','Manager']) or reporter_id = ems_private.actor_employee_id() or developer_id = ems_private.actor_employee_id() or tester_id = ems_private.actor_employee_id()
);
create policy ems_bug_cmt_read on public.ems_bug_comments for select to authenticated using (exists(select 1 from public.ems_bugs b where b.id = bug_id));
create policy ems_bug_cmt_insert on public.ems_bug_comments for insert to authenticated with check (exists(select 1 from public.ems_bugs b where b.id = bug_id));
create policy ems_bug_hist_read on public.ems_bug_history for select to authenticated using (exists(select 1 from public.ems_bugs b where b.id = bug_id));
create policy ems_bug_hist_insert on public.ems_bug_history for insert to authenticated with check (exists(select 1 from public.ems_bugs b where b.id = bug_id));

-- ============================================================================
-- 7. INTERNAL MESSAGING (Strict Participant-Only RLS — NO Admin Override!)
-- ============================================================================
create table if not exists public.ems_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct','group','department','project')),
  title text not null default '',
  department_ref text,
  project_id uuid references public.ems_projects(id) on delete set null,
  created_by_email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ems_conversation_members (
  conversation_id uuid not null references public.ems_conversations(id) on delete cascade,
  member_email text not null,
  employee_id text,
  muted boolean not null default false,
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, member_email)
);

create table if not exists public.ems_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ems_conversations(id) on delete cascade,
  sender_email text not null,
  reply_to_id uuid references public.ems_messages(id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 8000),
  pinned boolean not null default false,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ems_msg_conv_idx on public.ems_messages(conversation_id, created_at desc);

create table if not exists public.ems_message_reactions (
  message_id uuid not null references public.ems_messages(id) on delete cascade,
  member_email text not null,
  emoji text not null check (length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, member_email, emoji)
);

alter table public.ems_conversations enable row level security;
alter table public.ems_conversation_members enable row level security;
alter table public.ems_messages enable row level security;
alter table public.ems_message_reactions enable row level security;

revoke all on public.ems_conversations, public.ems_conversation_members, public.ems_messages, public.ems_message_reactions from public, anon, authenticated;
grant select, insert, update on public.ems_conversations, public.ems_conversation_members, public.ems_messages to authenticated;
grant select, insert, delete on public.ems_message_reactions to authenticated;
grant select, insert, update, delete on public.ems_conversations, public.ems_conversation_members, public.ems_messages, public.ems_message_reactions to service_role;

-- Privacy guarantee: ONLY members of a conversation can read its metadata or messages. (Uses definer helpers to avoid RLS recursion.)
create policy ems_conv_member_read on public.ems_conversations for select to authenticated using (
  ems_private.is_conversation_member(id) or created_by_email = (select a.email from ems_private.actor() a limit 1)
);
create policy ems_conv_insert on public.ems_conversations for insert to authenticated with check (
  created_by_email = (select a.email from ems_private.actor() a limit 1)
);
create policy ems_cm_read on public.ems_conversation_members for select to authenticated using (
  ems_private.is_conversation_member(conversation_id) or ems_private.is_conversation_creator(conversation_id)
);
create policy ems_cm_insert on public.ems_conversation_members for insert to authenticated with check (
  member_email = (select a.email from ems_private.actor() a limit 1)
  or ems_private.is_conversation_creator(conversation_id)
);
create policy ems_cm_update on public.ems_conversation_members for update to authenticated using (
  member_email = (select a.email from ems_private.actor() a limit 1)
);
create policy ems_msg_read on public.ems_messages for select to authenticated using (ems_private.is_conversation_member(conversation_id));
create policy ems_msg_insert on public.ems_messages for insert to authenticated with check (
  sender_email = (select a.email from ems_private.actor() a limit 1)
  and ems_private.is_conversation_member(conversation_id)
);
create policy ems_msg_update on public.ems_messages for update to authenticated using (
  sender_email = (select a.email from ems_private.actor() a limit 1)
);
create policy ems_rx_read on public.ems_message_reactions for select to authenticated using (
  exists(select 1 from public.ems_messages m where m.id = message_id and ems_private.is_conversation_member(m.conversation_id))
);
create policy ems_rx_write on public.ems_message_reactions for all to authenticated using (
  member_email = (select a.email from ems_private.actor() a limit 1)
);

-- ============================================================================
-- 8. PRIVATE PERSONAL NOTEPAD (Owner + Explicit Share Only)
-- ============================================================================
create table if not exists public.ems_notes (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null,
  title text not null check (length(trim(title)) between 1 and 200),
  content text not null default '',
  checklist jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
  category text not null default 'General' check (length(category) <= 60),
  tags text[] not null default array[]::text[],
  pinned boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ems_notes_owner_idx on public.ems_notes(owner_email, pinned desc, updated_at desc);

create table if not exists public.ems_note_shares (
  note_id uuid not null references public.ems_notes(id) on delete cascade,
  shared_with_email text not null,
  permission text not null default 'view' check (permission in ('view','edit')),
  shared_at timestamptz not null default now(),
  primary key (note_id, shared_with_email)
);

alter table public.ems_notes enable row level security;
alter table public.ems_note_shares enable row level security;
revoke all on public.ems_notes, public.ems_note_shares from public, anon, authenticated;
grant select, insert, update, delete on public.ems_notes, public.ems_note_shares to authenticated, service_role;

create policy ems_notes_read on public.ems_notes for select to authenticated using (
  owner_email = (select a.email from ems_private.actor() a limit 1)
  or ems_private.is_note_shared_with_me(id, false)
);
create policy ems_notes_insert on public.ems_notes for insert to authenticated with check (
  owner_email = (select a.email from ems_private.actor() a limit 1)
);
create policy ems_notes_update on public.ems_notes for update to authenticated using (
  owner_email = (select a.email from ems_private.actor() a limit 1)
  or ems_private.is_note_shared_with_me(id, true)
);
create policy ems_notes_delete on public.ems_notes for delete to authenticated using (
  owner_email = (select a.email from ems_private.actor() a limit 1)
);
create policy ems_note_shares_owner on public.ems_note_shares for all to authenticated using (ems_private.is_note_owner(note_id));

commit;
