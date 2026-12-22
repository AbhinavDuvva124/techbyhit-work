begin;
create schema if not exists ems_private;
revoke all on schema ems_private from public,anon,authenticated;
grant usage on schema ems_private to authenticated,service_role;
create table ems_private.settings (
  id integer primary key check(id=1),
  owner_email text not null check(owner_email=lower(trim(owner_email))),
  owner_attendance_id text,
  require_mfa boolean not null default false
);
revoke all on ems_private.settings from public,anon,authenticated;
grant select,insert,update on ems_private.settings to service_role;
-- Directory projection: the original workspace remains authoritative for employment.
create table public.ems_people (
  employee_id text primary key,
  name text not null,
  email text not null,
  department text not null,
  manager_id text,
  active boolean not null
);
alter table public.ems_people enable row level security;
revoke all on public.ems_people from public,anon,authenticated;
grant select,insert,update on public.ems_people to service_role;
create index ems_people_manager_idx on public.ems_people(manager_id);
create or replace function ems_private.sync_people() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.ems_people p set active=false where not exists(
    select 1 from jsonb_array_elements(coalesce(new.payload->'employees','[]'::jsonb)) e where e->>'id'=p.employee_id
  );
  insert into public.ems_people(employee_id,name,email,department,manager_id,active)
  select e->>'id',coalesce(e->>'name',''),lower(trim(coalesce(e->>'email',''))),
    coalesce(e->>'department',''),nullif(nullif(e->>'manager',''),'Unassigned'),e->>'status'='Active'
  from jsonb_array_elements(coalesce(new.payload->'employees','[]'::jsonb)) e
  on conflict(employee_id) do update set name=excluded.name,email=excluded.email,
    department=excluded.department,manager_id=excluded.manager_id,active=excluded.active;
  return new;
end $$;
revoke all on function ems_private.sync_people() from public,anon,authenticated;
create trigger ems_sync_people after insert or update of payload on public.workspace_state
for each row execute function ems_private.sync_people();
-- Initial projection without modifying historical workspace data.
insert into public.ems_people(employee_id,name,email,department,manager_id,active)
select e->>'id',coalesce(e->>'name',''),lower(trim(coalesce(e->>'email',''))),
coalesce(e->>'department',''),nullif(nullif(e->>'manager',''),'Unassigned'),e->>'status'='Active'
from public.workspace_state w cross join lateral jsonb_array_elements(coalesce(w.payload->'employees','[]'::jsonb)) e;
create function ems_private.actor() returns table(email text, employee_id text, role text)
language sql stable security definer set search_path='' as $$
  select lower(u.email),p.employee_id,'Admin'::text
    from auth.users u join ems_private.settings s on s.id=1 and lower(u.email)=s.owner_email
    left join public.ems_people p on p.employee_id=s.owner_attendance_id and p.active
    where u.id=auth.uid() and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<now())
      and coalesce(u.raw_app_meta_data->>'ems_password_rotation_v1','false')='true'
      and (not s.require_mfa or auth.jwt()->>'aal'='aal2')
  union all
  select lower(u.email),p.employee_id,m.role
    from auth.users u join public.workspace_members m on m.email=lower(u.email)
    join public.ems_people p on p.employee_id=m.employee_id and p.email=m.email and p.active
    join ems_private.settings s on s.id=1 and s.owner_email<>m.email
    where u.id=auth.uid() and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<now())
      and m.active=1 and m.user_id='supabase:'||u.id::text
      and (m.email<>'hr@techbyhit.com' or coalesce(u.raw_app_meta_data->>'ems_password_rotation_v1','false')='true')
      and (not s.require_mfa or m.role='Employee' or auth.jwt()->>'aal'='aal2')
$$;
revoke all on function ems_private.actor() from public,anon,authenticated;
create function ems_private.can_view_attendance(target text) returns boolean
language sql stable security definer set search_path='' as $$
select exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR') or a.employee_id=target or
  (a.role='Manager' and exists(select 1 from public.ems_people p where p.employee_id=target and p.manager_id=a.employee_id)))
$$;
revoke all on function ems_private.can_view_attendance(text) from public,anon,authenticated;
grant execute on function ems_private.can_view_attendance(text) to authenticated;
create table public.ems_attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.ems_people(employee_id) on delete restrict,
  work_mode text not null check(work_mode in ('Office','Remote')),
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  check(ended_at is null or ended_at>=started_at)
);
create unique index ems_attendance_single_active on public.ems_attendance_sessions(employee_id) where ended_at is null;
create index ems_attendance_employee_time on public.ems_attendance_sessions(employee_id,started_at desc);
create table public.ems_attendance_breaks (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.ems_attendance_sessions(id) on delete restrict,
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  check(ended_at is null or ended_at>=started_at)
);
create unique index ems_attendance_one_break on public.ems_attendance_breaks(session_id) where ended_at is null;
create index ems_attendance_break_session on public.ems_attendance_breaks(session_id,started_at);
alter table public.ems_attendance_sessions enable row level security;
alter table public.ems_attendance_breaks enable row level security;
revoke all on public.ems_attendance_sessions,public.ems_attendance_breaks from public,anon,authenticated;
grant select on public.ems_attendance_sessions,public.ems_attendance_breaks to authenticated;
grant select,insert,update on public.ems_attendance_sessions,public.ems_attendance_breaks to service_role;
create policy ems_attendance_read on public.ems_attendance_sessions for select to authenticated using(ems_private.can_view_attendance(employee_id));
create policy ems_break_read on public.ems_attendance_breaks for select to authenticated using(exists(select 1 from public.ems_attendance_sessions s where s.id=session_id));
create function ems_private.attendance_command(p_action text,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a record; sid uuid; bid uuid; ts timestamptz;
begin
  select * into a from ems_private.actor();
  if not found or a.employee_id is null then raise exception using errcode='42501',message='An active linked employee is required'; end if;
  if p_action is null or p_action not in ('checkin','checkout','start-break','end-break') then raise exception using errcode='22023',message='Unknown attendance action'; end if;
  -- All commands for one employee serialize. No client-supplied times or employee IDs.
  perform pg_advisory_xact_lock(hashtextextended(a.employee_id,18217));
  ts=clock_timestamp();
  select id into sid from public.ems_attendance_sessions where employee_id=a.employee_id and ended_at is null;
  if p_action='checkin' then
    if sid is not null then raise exception using errcode='22023',message='Already checked in'; end if;
    if p_mode is null or p_mode not in ('Office','Remote') then raise exception using errcode='22023',message='Choose a work location'; end if;
    insert into public.ems_attendance_sessions(employee_id,work_mode,started_at) values(a.employee_id,p_mode,ts);
  else
    if sid is null then raise exception using errcode='22023',message='Check in first'; end if;
    select id into bid from public.ems_attendance_breaks where session_id=sid and ended_at is null;
    if p_action='start-break' then
      if bid is not null then raise exception using errcode='22023',message='Break already active'; end if;
      insert into public.ems_attendance_breaks(session_id,started_at) values(sid,ts);
    elsif p_action='end-break' then
      if bid is null then raise exception using errcode='22023',message='No active break'; end if;
      update public.ems_attendance_breaks set ended_at=ts where id=bid;
    else
      if bid is not null then raise exception using errcode='22023',message='End the current break before checking out'; end if;
      update public.ems_attendance_sessions set ended_at=ts where id=sid;
    end if;
  end if;
  insert into public.workspace_audit(id,actor,action,time) values(gen_random_uuid()::text,a.email,'Attendance: '||p_action||' ('||a.employee_id||')',ts);
  return jsonb_build_object('ok',true,'serverNow',ts);
end $$;
revoke all on function ems_private.attendance_command(text,text) from public,anon,authenticated;
grant execute on function ems_private.attendance_command(text,text) to authenticated;
create function public.ems_attendance_command(p_action text,p_mode text default null) returns jsonb
language sql security invoker set search_path='' as $$ select ems_private.attendance_command(p_action,p_mode) $$;
revoke all on function public.ems_attendance_command(text,text) from public,anon,authenticated;
grant execute on function public.ems_attendance_command(text,text) to authenticated;
create function ems_private.attendance_context() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
  select * into a from ems_private.actor();
  if not found then raise exception using errcode='42501',message='Workspace access required'; end if;
  return jsonb_build_object('employeeId',a.employee_id,'role',a.role);
end $$;
revoke all on function ems_private.attendance_context() from public,anon,authenticated;
grant execute on function ems_private.attendance_context() to authenticated;
create function public.ems_attendance_read(p_days integer default 31) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare ctx jsonb; from_time timestamptz; rows jsonb;
begin
  ctx=ems_private.attendance_context();
  from_time=now()-make_interval(days=>greatest(1,least(coalesce(p_days,31),92)));
  select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('breaks',
    (select coalesce(jsonb_agg(to_jsonb(b) order by b.started_at),'[]'::jsonb) from public.ems_attendance_breaks b where b.session_id=s.id))
    order by s.started_at desc),'[]'::jsonb) into rows
  from (select * from public.ems_attendance_sessions where ended_at is null or ended_at>=from_time order by started_at desc limit 5000) s;
  return ctx||jsonb_build_object('serverNow',clock_timestamp(),'sessions',rows);
end $$;
revoke all on function public.ems_attendance_read(integer) from public,anon,authenticated;
grant execute on function public.ems_attendance_read(integer) to authenticated;
commit;
