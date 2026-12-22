-- TechbyHIT One EMS — Additive Schema Alignment, RLS Policies, Role Permissions & Auth Hardening
-- Safe and idempotent on both fresh installations and staging databases that already ran workflows_and_meetings/productivity.
-- Does NOT modify historical migrations and does NOT delete any records.

-- 1. Remove hardcoded email password-rotation check from ems_private.actor()
CREATE OR REPLACE FUNCTION ems_private.actor()
 RETURNS TABLE(email text, employee_id text, role text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select lower(u.email), p.employee_id, 'Admin'::text
    from auth.users u
    join ems_private.settings s on s.id = 1 and lower(u.email) = s.owner_email
    left join public.ems_people p on p.employee_id = s.owner_attendance_id and p.active
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until < now())
      and coalesce(u.raw_app_meta_data->>'ems_password_rotation_v1', 'false') = 'true'
      and (not s.require_mfa or auth.jwt()->>'aal' = 'aal2')
  union all
  select lower(u.email), p.employee_id, m.role
    from auth.users u
    join public.workspace_members m on m.email = lower(u.email)
    join public.ems_people p on p.employee_id = m.employee_id and p.email = m.email and p.active
    join ems_private.settings s on s.id = 1 and s.owner_email <> m.email
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until < now())
      and m.active = 1
      and m.user_id = 'supabase:' || u.id::text
      and (
        coalesce(u.raw_app_meta_data->>'ems_force_password_rotation', 'false') <> 'true'
        or coalesce(u.raw_app_meta_data->>'ems_password_rotation_v1', 'false') = 'true'
      )
      and (not s.require_mfa or m.role = 'Employee' or auth.jwt()->>'aal' = 'aal2')
$function$;

-- 2. Missing sub-tables referenced by enterprise API routes
CREATE TABLE IF NOT EXISTS public.ems_project_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.ems_projects(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  due_date date,
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','In Progress','Completed','Cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_task_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.ems_tasks(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 240),
  done boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_task_time_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.ems_tasks(id) ON DELETE CASCADE,
  employee_id text NOT NULL,
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  work_date date NOT NULL DEFAULT current_date,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_task_extensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.ems_tasks(id) ON DELETE CASCADE,
  requested_by text NOT NULL,
  requested_due_date date NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_task_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.ems_tasks(id) ON DELETE CASCADE,
  actor_email text NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_leave_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id text NOT NULL,
  leave_type text NOT NULL,
  year integer NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  allocated numeric(6,2) NOT NULL DEFAULT 0,
  used numeric(6,2) NOT NULL DEFAULT 0,
  carry_forward numeric(6,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, leave_type, year)
);

CREATE TABLE IF NOT EXISTS public.ems_leave_balance_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id text NOT NULL,
  leave_type text NOT NULL,
  year integer NOT NULL,
  delta numeric(6,2) NOT NULL,
  reason text NOT NULL,
  request_id uuid REFERENCES public.ems_leave_requests(id) ON DELETE SET NULL,
  actor_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_meeting_action_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.ems_meetings(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 240),
  owner_id text,
  due_date date,
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','In Progress','Completed','Cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_bug_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bug_id uuid NOT NULL REFERENCES public.ems_bugs(id) ON DELETE CASCADE,
  author_email text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ems_bug_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bug_id uuid NOT NULL REFERENCES public.ems_bugs(id) ON DELETE CASCADE,
  actor_email text NOT NULL,
  to_status text NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Additive columns & safe defaults on pre-existing staging tables
ALTER TABLE public.ems_tasks
  ADD COLUMN IF NOT EXISTS task_code text,
  ADD COLUMN IF NOT EXISTS milestone_id uuid REFERENCES public.ems_project_milestones(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assignee_id text,
  ADD COLUMN IF NOT EXISTS reviewer_id text,
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS estimated_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recurrence_rule text,
  ADD COLUMN IF NOT EXISTS parent_task_id uuid REFERENCES public.ems_tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS depends_on_task_id uuid REFERENCES public.ems_tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.ems_tasks
  ALTER COLUMN starts_on DROP NOT NULL,
  ALTER COLUMN due_on DROP NOT NULL,
  ALTER COLUMN category SET DEFAULT 'General',
  ALTER COLUMN tags SET DEFAULT '',
  ALTER COLUMN submission SET DEFAULT '',
  ALTER COLUMN review_note SET DEFAULT '',
  ALTER COLUMN description SET DEFAULT '',
  ALTER COLUMN status SET DEFAULT 'To Do',
  ALTER COLUMN priority SET DEFAULT 'Medium',
  ALTER COLUMN progress SET DEFAULT 0;

ALTER TABLE public.ems_task_comments
  ADD COLUMN IF NOT EXISTS author_email text,
  ADD COLUMN IF NOT EXISTS author_employee_id text;
ALTER TABLE public.ems_task_comments ALTER COLUMN author SET DEFAULT '';

ALTER TABLE public.ems_bugs
  ADD COLUMN IF NOT EXISTS bug_code text,
  ADD COLUMN IF NOT EXISTS reproduction_steps text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expected_result text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS actual_result text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS developer_id text,
  ADD COLUMN IF NOT EXISTS tester_id text,
  ADD COLUMN IF NOT EXISTS resolution_notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.ems_bugs
  ALTER COLUMN category SET DEFAULT 'General',
  ALTER COLUMN steps SET DEFAULT '',
  ALTER COLUMN expected SET DEFAULT '',
  ALTER COLUMN actual SET DEFAULT '',
  ALTER COLUMN environment SET DEFAULT 'staging',
  ALTER COLUMN description SET DEFAULT '',
  ALTER COLUMN reporter_id DROP NOT NULL;

ALTER TABLE public.ems_leave_policies
  ADD COLUMN IF NOT EXISTS leave_type text,
  ADD COLUMN IF NOT EXISTS annual_days numeric(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS monthly_accrual numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS carry_forward_limit numeric(6,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS allow_half_day boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS requires_hr_approval boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
UPDATE public.ems_leave_policies SET leave_type = name WHERE leave_type IS NULL;

ALTER TABLE public.ems_leave_requests
  ADD COLUMN IF NOT EXISTS leave_type text,
  ADD COLUMN IF NOT EXISTS from_date date,
  ADD COLUMN IF NOT EXISTS to_date date,
  ADD COLUMN IF NOT EXISTS day_part text NOT NULL DEFAULT 'Full Day',
  ADD COLUMN IF NOT EXISTS total_days numeric(5,2),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.ems_leave_requests
  ALTER COLUMN policy_id DROP NOT NULL,
  ALTER COLUMN starts_on DROP NOT NULL,
  ALTER COLUMN ends_on DROP NOT NULL,
  ALTER COLUMN half_day SET DEFAULT false,
  ALTER COLUMN days DROP NOT NULL,
  ALTER COLUMN manager_note SET DEFAULT '',
  ALTER COLUMN hr_note SET DEFAULT '';

ALTER TABLE public.ems_meetings
  ADD COLUMN IF NOT EXISTS organizer_id text,
  ADD COLUMN IF NOT EXISTS organizer_email text,
  ADD COLUMN IF NOT EXISTS meeting_link text,
  ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS recurrence_rule text,
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'Participants',
  ADD COLUMN IF NOT EXISTS minutes_of_meeting text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Scheduled',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.ems_meetings
  ALTER COLUMN organizer SET DEFAULT '',
  ALTER COLUMN agenda SET DEFAULT '',
  ALTER COLUMN link SET DEFAULT '',
  ALTER COLUMN notes SET DEFAULT '',
  ALTER COLUMN cancelled SET DEFAULT false;

ALTER TABLE public.ems_meeting_participants
  ALTER COLUMN rsvp SET DEFAULT 'Invited',
  ALTER COLUMN attendance SET DEFAULT 'Pending';

ALTER TABLE public.ems_conversations
  ADD COLUMN IF NOT EXISTS department_ref text,
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.ems_projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by_email text;
ALTER TABLE public.ems_conversations
  ALTER COLUMN created_by SET DEFAULT '',
  ALTER COLUMN title SET DEFAULT '';

ALTER TABLE public.ems_conversation_members
  ADD COLUMN IF NOT EXISTS member_email text,
  ADD COLUMN IF NOT EXISTS muted boolean NOT NULL DEFAULT false;
ALTER TABLE public.ems_conversation_members
  ALTER COLUMN employee_id SET DEFAULT '',
  ALTER COLUMN archived SET DEFAULT false;

ALTER TABLE public.ems_messages
  ADD COLUMN IF NOT EXISTS sender_email text,
  ADD COLUMN IF NOT EXISTS reply_to_id uuid REFERENCES public.ems_messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.ems_messages
  ALTER COLUMN sender_id SET DEFAULT '';

ALTER TABLE public.ems_notes
  ADD COLUMN IF NOT EXISTS owner_email text,
  ADD COLUMN IF NOT EXISTS content text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.ems_notes
  ALTER COLUMN owner_id SET DEFAULT '',
  ALTER COLUMN body SET DEFAULT '',
  ALTER COLUMN tags SET DEFAULT '',
  ALTER COLUMN category SET DEFAULT 'General',
  ALTER COLUMN pinned SET DEFAULT false,
  ALTER COLUMN archived SET DEFAULT false;

ALTER TABLE public.ems_note_shares
  ADD COLUMN IF NOT EXISTS shared_with_email text,
  ADD COLUMN IF NOT EXISTS permission text NOT NULL DEFAULT 'view';
ALTER TABLE public.ems_note_shares
  ALTER COLUMN employee_id SET DEFAULT '';

ALTER TABLE public.ems_temporary_access_grants
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- Unique indexes for idempotent queries / foreign-key look-ups
CREATE UNIQUE INDEX IF NOT EXISTS idx_ems_leave_policies_leave_type ON public.ems_leave_policies(leave_type) WHERE leave_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ems_tasks_assignee ON public.ems_tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_ems_tasks_due_date ON public.ems_tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_ems_conv_members_email ON public.ems_conversation_members(member_email);
CREATE INDEX IF NOT EXISTS idx_ems_messages_conv_created ON public.ems_messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ems_notes_owner_email ON public.ems_notes(owner_email);
CREATE INDEX IF NOT EXISTS idx_ems_note_shares_email ON public.ems_note_shares(shared_with_email);
CREATE INDEX IF NOT EXISTS idx_ems_notif_recipient ON public.ems_notifications(recipient_id, created_at DESC);

-- 4. Private helper functions for non-recursive RLS
CREATE OR REPLACE FUNCTION ems_private.is_conversation_member(p_conv_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(
    select 1 from public.ems_conversation_members m
    join ems_private.actor() a on (
      (m.member_email is not null and lower(m.member_email) = a.email)
      or (m.employee_id <> '' and a.employee_id is not null and m.employee_id = a.employee_id)
    )
    where m.conversation_id = p_conv_id
  )
$function$;

CREATE OR REPLACE FUNCTION ems_private.is_note_owner(p_note_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(
    select 1 from public.ems_notes n
    join ems_private.actor() a on (
      (n.owner_email is not null and lower(n.owner_email) = a.email)
      or (n.owner_id <> '' and a.employee_id is not null and n.owner_id = a.employee_id)
    )
    where n.id = p_note_id
  )
$function$;

CREATE OR REPLACE FUNCTION ems_private.is_note_shared_with_actor(p_note_id uuid, p_require_edit boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(
    select 1 from public.ems_note_shares s
    join ems_private.actor() a on (
      (s.shared_with_email is not null and lower(s.shared_with_email) = a.email)
      or (s.employee_id <> '' and a.employee_id is not null and s.employee_id = a.employee_id)
    )
    where s.note_id = p_note_id
      and (not p_require_edit or s.permission = 'edit')
  )
$function$;

CREATE OR REPLACE FUNCTION ems_private.decide_leave_request(p_id uuid, p_decision text, p_reason text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor record;
  v_req public.ems_leave_requests%ROWTYPE;
  v_days numeric;
  v_type text;
  v_year integer;
  v_next_status text;
begin
  select * into v_actor from ems_private.actor() limit 1;
  if not found then
    raise exception using errcode = '42501', message = 'Workspace access required.';
  end if;
  if p_decision not in ('Approved','Rejected','Cancelled') then
    raise exception using errcode = '22023', message = 'Invalid leave decision.';
  end if;
  select * into v_req from public.ems_leave_requests where id = p_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Leave request not found.';
  end if;
  if p_decision = 'Cancelled' then
    if v_actor.employee_id is distinct from v_req.employee_id and v_actor.role not in ('Admin','HR') then
      raise exception using errcode = '42501', message = 'Only the applicant, HR, or Administrator can cancel leave.';
    end if;
    v_next_status := 'Cancelled';
  else
    if v_actor.employee_id is not null and v_actor.employee_id = v_req.employee_id then
      raise exception using errcode = '42501', message = 'Self-approval of leave requests is prohibited.';
    end if;
    if v_actor.role not in ('Admin','HR','Manager') then
      raise exception using errcode = '42501', message = 'Manager, HR, or Administrator permission required.';
    end if;
    v_next_status := p_decision;
  end if;

  v_days := coalesce(v_req.total_days, v_req.days, 0);
  v_type := coalesce(v_req.leave_type, 'Casual Leave');
  v_year := extract(year from coalesce(v_req.from_date, v_req.starts_on, current_date))::int;

  update public.ems_leave_requests
    set status = v_next_status,
        hr_note = case when v_actor.role in ('Admin','HR') and p_reason is not null then p_reason else hr_note end,
        manager_note = case when v_actor.role = 'Manager' and p_reason is not null then p_reason else manager_note end,
        updated_at = pg_catalog.now()
    where id = p_id;

  if v_next_status = 'Approved' and v_days > 0 then
    insert into public.ems_leave_balances(employee_id, leave_type, year, allocated, used, carry_forward)
      values (v_req.employee_id, v_type, v_year, 0, v_days, 0)
      on conflict (employee_id, leave_type, year) do update
        set used = public.ems_leave_balances.used + v_days, updated_at = pg_catalog.now();
    insert into public.ems_leave_balance_ledger(employee_id, leave_type, year, delta, reason, request_id, actor_email)
      values (v_req.employee_id, v_type, v_year, -v_days, coalesce(p_reason, 'Leave approved'), p_id, v_actor.email);
  end if;

  return jsonb_build_object('ok', true, 'id', p_id, 'status', v_next_status);
end $function$;

CREATE OR REPLACE FUNCTION public.ems_decide_leave_request(p_id uuid, p_decision text, p_reason text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
  select ems_private.decide_leave_request(p_id, p_decision, p_reason);
$function$;

REVOKE ALL ON FUNCTION ems_private.decide_leave_request(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ems_decide_leave_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ems_private.decide_leave_request(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ems_decide_leave_request(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION ems_private.is_conversation_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ems_private.is_note_owner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ems_private.is_note_shared_with_actor(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ems_private.is_conversation_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ems_private.is_note_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ems_private.is_note_shared_with_actor(uuid, boolean) TO authenticated;

-- 5. Enable RLS & grant least-privilege access on all enterprise tables
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'ems_project_milestones','ems_task_checklists','ems_task_time_logs','ems_task_extensions','ems_task_activity',
    'ems_leave_balances','ems_leave_balance_ledger','ems_meeting_action_items','ems_bug_comments','ems_bug_history',
    'ems_tasks','ems_task_assignees','ems_task_checklist','ems_task_comments',
    'ems_leave_policies','ems_leave_allocations','ems_leave_requests',
    'ems_meetings','ems_meeting_participants','ems_notifications',
    'ems_bugs','ems_bug_events','ems_conversations','ems_conversation_members','ems_messages',
    'ems_notes','ems_note_shares','ems_performance'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', tbl);
  END LOOP;
END $$;

-- Drop & recreate policies idempotently (TO authenticated, zero auth.role(), zero user_metadata)
DROP POLICY IF EXISTS ems_proj_ms_rw ON public.ems_project_milestones;
CREATE POLICY ems_proj_ms_rw ON public.ems_project_milestones FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor()))
  WITH CHECK (ems_private.has_role(ARRAY['Admin','Manager']));

DROP POLICY IF EXISTS ems_tasks_read ON public.ems_tasks;
CREATE POLICY ems_tasks_read ON public.ems_tasks FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR','Manager') or (a.employee_id is not null and (assignee_id = a.employee_id or created_by = a.email or reviewer_id = a.employee_id))));
DROP POLICY IF EXISTS ems_tasks_ins ON public.ems_tasks;
CREATE POLICY ems_tasks_ins ON public.ems_tasks FOR INSERT TO authenticated
  WITH CHECK (ems_private.has_role(ARRAY['Admin','Manager']));
DROP POLICY IF EXISTS ems_tasks_upd ON public.ems_tasks;
CREATE POLICY ems_tasks_upd ON public.ems_tasks FOR UPDATE TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager') or (a.employee_id is not null and assignee_id = a.employee_id)))
  WITH CHECK (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager') or (a.employee_id is not null and assignee_id = a.employee_id)));

DROP POLICY IF EXISTS ems_task_sub_read ON public.ems_task_checklists;
CREATE POLICY ems_task_sub_read ON public.ems_task_checklists FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_task_oldchk_read ON public.ems_task_checklist;
CREATE POLICY ems_task_oldchk_read ON public.ems_task_checklist FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_task_asg_read ON public.ems_task_assignees;
CREATE POLICY ems_task_asg_read ON public.ems_task_assignees FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_task_cmt_rw ON public.ems_task_comments;
CREATE POLICY ems_task_cmt_rw ON public.ems_task_comments FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_task_time_rw ON public.ems_task_time_logs;
CREATE POLICY ems_task_time_rw ON public.ems_task_time_logs FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager','HR') or employee_id = a.employee_id))
  WITH CHECK (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager') or employee_id = a.employee_id));
DROP POLICY IF EXISTS ems_task_ext_rw ON public.ems_task_extensions;
CREATE POLICY ems_task_ext_rw ON public.ems_task_extensions FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_task_act_rw ON public.ems_task_activity;
CREATE POLICY ems_task_act_rw ON public.ems_task_activity FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));

DROP POLICY IF EXISTS ems_lpol_read ON public.ems_leave_policies;
CREATE POLICY ems_lpol_read ON public.ems_leave_policies FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_lpol_write ON public.ems_leave_policies;
CREATE POLICY ems_lpol_write ON public.ems_leave_policies FOR ALL TO authenticated
  USING (ems_private.has_role(ARRAY['Admin','HR'])) WITH CHECK (ems_private.has_role(ARRAY['Admin','HR']));
DROP POLICY IF EXISTS ems_lalloc_read ON public.ems_leave_allocations;
CREATE POLICY ems_lalloc_read ON public.ems_leave_allocations FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR') or employee_id = a.employee_id));
DROP POLICY IF EXISTS ems_lbal_read ON public.ems_leave_balances;
CREATE POLICY ems_lbal_read ON public.ems_leave_balances FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR','Manager') or employee_id = a.employee_id));
DROP POLICY IF EXISTS ems_lled_read ON public.ems_leave_balance_ledger;
CREATE POLICY ems_lled_read ON public.ems_leave_balance_ledger FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR') or employee_id = a.employee_id));
DROP POLICY IF EXISTS ems_lreq_read ON public.ems_leave_requests;
CREATE POLICY ems_lreq_read ON public.ems_leave_requests FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR','Manager') or employee_id = a.employee_id));
DROP POLICY IF EXISTS ems_lreq_ins ON public.ems_leave_requests;
CREATE POLICY ems_lreq_ins ON public.ems_leave_requests FOR INSERT TO authenticated
  WITH CHECK (exists(select 1 from ems_private.actor() a where a.employee_id is not null and employee_id = a.employee_id));

DROP POLICY IF EXISTS ems_mtg_read ON public.ems_meetings;
CREATE POLICY ems_mtg_read ON public.ems_meetings FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR') or visibility = 'Company' or organizer_email = a.email or exists(select 1 from public.ems_meeting_participants p where p.meeting_id = ems_meetings.id and p.employee_id = a.employee_id)));
DROP POLICY IF EXISTS ems_mtg_ins ON public.ems_meetings;
CREATE POLICY ems_mtg_ins ON public.ems_meetings FOR INSERT TO authenticated
  WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_mtg_upd ON public.ems_meetings;
CREATE POLICY ems_mtg_upd ON public.ems_meetings FOR UPDATE TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager') or organizer_email = a.email))
  WITH CHECK (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager') or organizer_email = a.email));
DROP POLICY IF EXISTS ems_mtg_part_rw ON public.ems_meeting_participants;
CREATE POLICY ems_mtg_part_rw ON public.ems_meeting_participants FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_mtg_act_rw ON public.ems_meeting_action_items;
CREATE POLICY ems_mtg_act_rw ON public.ems_meeting_action_items FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));

-- Private notifications: recipient-only
DROP POLICY IF EXISTS ems_notif_self ON public.ems_notifications;
CREATE POLICY ems_notif_self ON public.ems_notifications FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.employee_id is not null and recipient_id = a.employee_id))
  WITH CHECK (exists(select 1 from ems_private.actor() a where a.employee_id is not null and recipient_id = a.employee_id));

-- Bugs & history
DROP POLICY IF EXISTS ems_bugs_rw ON public.ems_bugs;
CREATE POLICY ems_bugs_rw ON public.ems_bugs FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_bug_cmt_rw ON public.ems_bug_comments;
CREATE POLICY ems_bug_cmt_rw ON public.ems_bug_comments FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_bug_hist_rw ON public.ems_bug_history;
CREATE POLICY ems_bug_hist_rw ON public.ems_bug_history FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor())) WITH CHECK (exists(select 1 from ems_private.actor()));
DROP POLICY IF EXISTS ems_bug_evt_read ON public.ems_bug_events;
CREATE POLICY ems_bug_evt_read ON public.ems_bug_events FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor()));

-- Private messaging: strictly conversation members only (Admins do NOT automatically read private DMs!)
DROP POLICY IF EXISTS ems_conv_read ON public.ems_conversations;
CREATE POLICY ems_conv_read ON public.ems_conversations FOR SELECT TO authenticated
  USING (ems_private.is_conversation_member(id) or exists(select 1 from ems_private.actor() a where created_by_email = a.email));
DROP POLICY IF EXISTS ems_conv_ins ON public.ems_conversations;
CREATE POLICY ems_conv_ins ON public.ems_conversations FOR INSERT TO authenticated
  WITH CHECK (exists(select 1 from ems_private.actor() a where created_by_email = a.email));
DROP POLICY IF EXISTS ems_cmem_read ON public.ems_conversation_members;
CREATE POLICY ems_cmem_read ON public.ems_conversation_members FOR SELECT TO authenticated
  USING (ems_private.is_conversation_member(conversation_id));
DROP POLICY IF EXISTS ems_cmem_ins ON public.ems_conversation_members;
CREATE POLICY ems_cmem_ins ON public.ems_conversation_members FOR INSERT TO authenticated
  WITH CHECK (exists(select 1 from ems_private.actor() a where member_email = a.email or exists(select 1 from public.ems_conversations c where c.id = conversation_id and c.created_by_email = a.email)));
DROP POLICY IF EXISTS ems_cmem_upd ON public.ems_conversation_members;
CREATE POLICY ems_cmem_upd ON public.ems_conversation_members FOR UPDATE TO authenticated
  USING (exists(select 1 from ems_private.actor() a where member_email = a.email))
  WITH CHECK (exists(select 1 from ems_private.actor() a where member_email = a.email));
DROP POLICY IF EXISTS ems_msg_read ON public.ems_messages;
CREATE POLICY ems_msg_read ON public.ems_messages FOR SELECT TO authenticated
  USING (ems_private.is_conversation_member(conversation_id));
DROP POLICY IF EXISTS ems_msg_ins ON public.ems_messages;
CREATE POLICY ems_msg_ins ON public.ems_messages FOR INSERT TO authenticated
  WITH CHECK (ems_private.is_conversation_member(conversation_id) and exists(select 1 from ems_private.actor() a where sender_email = a.email));
DROP POLICY IF EXISTS ems_msg_upd ON public.ems_messages;
CREATE POLICY ems_msg_upd ON public.ems_messages FOR UPDATE TO authenticated
  USING (exists(select 1 from ems_private.actor() a where sender_email = a.email))
  WITH CHECK (exists(select 1 from ems_private.actor() a where sender_email = a.email));

-- Private personal notepad: owner or explicit share only
DROP POLICY IF EXISTS ems_notes_read ON public.ems_notes;
CREATE POLICY ems_notes_read ON public.ems_notes FOR SELECT TO authenticated
  USING (ems_private.is_note_owner(id) or ems_private.is_note_shared_with_actor(id, false));
DROP POLICY IF EXISTS ems_notes_ins ON public.ems_notes;
CREATE POLICY ems_notes_ins ON public.ems_notes FOR INSERT TO authenticated
  WITH CHECK (exists(select 1 from ems_private.actor() a where owner_email = a.email));
DROP POLICY IF EXISTS ems_notes_upd ON public.ems_notes;
CREATE POLICY ems_notes_upd ON public.ems_notes FOR UPDATE TO authenticated
  USING (ems_private.is_note_owner(id) or ems_private.is_note_shared_with_actor(id, true))
  WITH CHECK (ems_private.is_note_owner(id) or ems_private.is_note_shared_with_actor(id, true));
DROP POLICY IF EXISTS ems_notes_del ON public.ems_notes;
CREATE POLICY ems_notes_del ON public.ems_notes FOR DELETE TO authenticated
  USING (ems_private.is_note_owner(id));
DROP POLICY IF EXISTS ems_nshare_rw ON public.ems_note_shares;
CREATE POLICY ems_nshare_rw ON public.ems_note_shares FOR ALL TO authenticated
  USING (ems_private.is_note_owner(note_id) or exists(select 1 from ems_private.actor() a where shared_with_email = a.email))
  WITH CHECK (ems_private.is_note_owner(note_id));

-- Performance records: Admin/HR/Manager or self
DROP POLICY IF EXISTS ems_perf_read ON public.ems_performance;
CREATE POLICY ems_perf_read ON public.ems_performance FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR','Manager') or employee_id = a.employee_id));
DROP POLICY IF EXISTS ems_perf_write ON public.ems_performance;
CREATE POLICY ems_perf_write ON public.ems_performance FOR ALL TO authenticated
  USING (ems_private.has_role(ARRAY['Admin','HR','Manager']))
  WITH CHECK (ems_private.has_role(ARRAY['Admin','HR','Manager']));

-- 6. Seed default role permissions (idempotent; only structural RBAC defaults, no fake employees)
INSERT INTO public.ems_role_permissions(role_code, module, permission_code, scope, effect) VALUES
  ('system_admin','access_control','manage','company','allow'),
  ('system_admin','access_control','view','company','allow'),
  ('system_admin','recycle_bin','restore','company','allow'),
  ('system_admin','backups','manage','company','allow'),
  ('system_admin','audit_logs','view','company','allow'),
  ('ceo','dashboard','view','company','allow'),
  ('ceo','departments','view','company','allow'),
  ('ceo','approvals','approve','company','allow'),
  ('ceo','reports','export','company','allow'),
  ('coo','dashboard','view','company','allow'),
  ('coo','operations','manage','company','allow'),
  ('coo','approvals','approve','company','allow'),
  ('cto','dashboard','view','company','allow'),
  ('cto','technical_ops','manage','assigned_departments','allow'),
  ('cto','releases','approve','assigned_departments','allow'),
  ('general_manager','dashboard','view','company','allow'),
  ('general_manager','tasks','assign','company','allow'),
  ('general_manager','approvals','review','company','allow'),
  ('finance_manager','finance','manage','department','allow'),
  ('finance_manager','payroll','create','department','allow'),
  ('finance_manager','invoices','create','department','allow'),
  ('hr_manager','employees','manage','company','allow'),
  ('hr_manager','recruitment','manage','company','allow'),
  ('hr_manager','attendance','manage','company','allow'),
  ('hr_manager','leave','review','company','allow'),
  ('product_manager','product','manage','department','allow'),
  ('product_manager','projects','create','department','allow'),
  ('marketing_manager','marketing','manage','department','allow'),
  ('marketing_manager','crm','manage','department','allow'),
  ('department_head','tasks','assign','department','allow'),
  ('department_head','leave','review','department','allow'),
  ('team_leader','tasks','review','team','allow'),
  ('team_leader','meetings','create','team','allow'),
  ('employee','attendance','create','own','allow'),
  ('employee','leave','create','own','allow'),
  ('employee','tasks','edit','assigned','allow'),
  ('employee','notes','manage','own','allow'),
  ('trainee','tasks','view','assigned','allow'),
  ('trainee','attendance','create','own','allow'),
  ('intern','tasks','view','assigned','allow'),
  ('intern','attendance','create','own','allow')
ON CONFLICT DO NOTHING;

-- 7. Expand relational backup RPC to include all enterprise, RBAC & corporate OS tables
CREATE OR REPLACE FUNCTION public.ems_export_relational_backup()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return jsonb_build_object(
    'exportedAt', pg_catalog.now(),
    'people', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_people t), '[]'::jsonb),
    'shifts', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_shifts t), '[]'::jsonb),
    'attendanceSessions', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attendance_sessions t), '[]'::jsonb),
    'attendanceBreaks', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attendance_breaks t), '[]'::jsonb),
    'attendanceCorrections', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attendance_corrections t), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_projects t), '[]'::jsonb),
    'projectMilestones', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_project_milestones t), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_tasks t), '[]'::jsonb),
    'taskAssignees', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_assignees t), '[]'::jsonb),
    'taskComments', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_comments t), '[]'::jsonb),
    'taskChecklists', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_checklists t), '[]'::jsonb),
    'taskTimeLogs', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_time_logs t), '[]'::jsonb),
    'taskExtensions', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_task_extensions t), '[]'::jsonb),
    'leavePolicies', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_leave_policies t), '[]'::jsonb),
    'leaveAllocations', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_leave_allocations t), '[]'::jsonb),
    'leaveBalances', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_leave_balances t), '[]'::jsonb),
    'leaveBalanceLedger', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_leave_balance_ledger t), '[]'::jsonb),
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
    'noteShares', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_note_shares t), '[]'::jsonb)
  ) || jsonb_build_object(
    'performance', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_performance t), '[]'::jsonb),
    'jobOpenings', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_job_openings t), '[]'::jsonb),
    'candidates', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_candidates t), '[]'::jsonb),
    'internships', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_internships t), '[]'::jsonb),
    'resignations', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_resignations t), '[]'::jsonb),
    'goals', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_goals t), '[]'::jsonb),
    'attachmentsMetadata', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_attachments t), '[]'::jsonb),
    'roles', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_roles t), '[]'::jsonb),
    'permissions', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_permissions t), '[]'::jsonb),
    'rolePermissions', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_role_permissions t), '[]'::jsonb),
    'employeeRoles', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_employee_roles t), '[]'::jsonb),
    'permissionOverrides', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_employee_permission_overrides t), '[]'::jsonb),
    'departments', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_departments t), '[]'::jsonb),
    'masterDirectory', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_employee_master_directory t), '[]'::jsonb),
    'emailAliases', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_email_aliases t), '[]'::jsonb),
    'approvalPolicies', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_approval_policies t), '[]'::jsonb),
    'approvalRequests', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_approval_requests t), '[]'::jsonb),
    'approvalSteps', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_approval_steps t), '[]'::jsonb),
    'recycleBin', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_recycle_bin t), '[]'::jsonb),
    'accessAuditLogs', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_access_audit_logs t), '[]'::jsonb),
    'budgets', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_budgets t), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_invoices t), '[]'::jsonb),
    'vendors', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_vendors t), '[]'::jsonb),
    'financialLedger', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_financial_ledger t), '[]'::jsonb),
    'crmLeads', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_crm_leads t), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_products t), '[]'::jsonb),
    'productFeatures', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_product_features t), '[]'::jsonb),
    'releases', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_releases t), '[]'::jsonb),
    'supportTickets', coalesce((select jsonb_agg(to_jsonb(t)) from public.ems_support_tickets t), '[]'::jsonb)
  );
end $function$;
