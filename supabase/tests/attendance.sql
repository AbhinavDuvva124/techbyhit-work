-- Staging only. All test fixtures and mutations roll back, including audit records.
begin;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
('00000000-0000-4000-8000-000000000001','attendance-worker@example.test',now(),'{}'),
('00000000-0000-4000-8000-000000000002','attendance-manager@example.test',now(),'{}'),
('00000000-0000-4000-8000-000000000003','attendance-hr@example.test',now(),'{}'),
('00000000-0000-4000-8000-000000000004','attendance-other@example.test',now(),'{}'),
('00000000-0000-4000-8000-000000000005','attendance-inactive@example.test',now(),'{}'),
('00000000-0000-4000-8000-000000000006','abhinavkumar89456@gmail.com',now(),'{"ems_password_rotation_v1":true}');
update public.workspace_state set payload=jsonb_set(payload,'{employees}','[
{"id":"QA-1","name":"QA Worker","email":"attendance-worker@example.test","department":"QA","manager":"QA-2","status":"Active"},
{"id":"QA-2","name":"QA Manager","email":"attendance-manager@example.test","department":"QA","status":"Active"},
{"id":"QA-3","name":"QA HR","email":"attendance-hr@example.test","department":"QA","status":"Active"},
{"id":"QA-4","name":"QA Other","email":"attendance-other@example.test","department":"QA","status":"Active"},
{"id":"QA-5","name":"QA Inactive","email":"attendance-inactive@example.test","department":"QA","status":"Inactive"}
]'::jsonb) where id=1;
insert into public.workspace_members(email,user_id,employee_id,role,active) values
('attendance-worker@example.test','supabase:00000000-0000-4000-8000-000000000001','QA-1','Employee',1),
('attendance-manager@example.test','supabase:00000000-0000-4000-8000-000000000002','QA-2','Manager',1),
('attendance-hr@example.test','supabase:00000000-0000-4000-8000-000000000003','QA-3','HR',1),
('attendance-other@example.test','supabase:00000000-0000-4000-8000-000000000004','QA-4','Employee',1),
('attendance-inactive@example.test','supabase:00000000-0000-4000-8000-000000000005','QA-5','Employee',1);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
begin
  perform public.ems_attendance_command('checkin','Office');
  begin perform public.ems_attendance_command('checkin','Office'); raise exception 'Duplicate check-in accepted'; exception when invalid_parameter_value then null; end;
  perform public.ems_attendance_command('start-break',null);
  begin perform public.ems_attendance_command('start-break',null); raise exception 'Duplicate break accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.ems_attendance_command('checkout',null); raise exception 'Checkout during break accepted'; exception when invalid_parameter_value then null; end;
  perform public.ems_attendance_command('end-break',null);
  perform public.ems_attendance_command('checkout',null);
  perform public.ems_attendance_command('checkin','Remote');
  perform public.ems_attendance_command('checkout',null);
  if (select count(*) from public.ems_attendance_sessions)<>2 then raise exception 'Session count mismatch'; end if;
  if (select count(*) from public.ems_attendance_breaks)<>1 then raise exception 'Break count mismatch'; end if;
  begin insert into public.ems_attendance_sessions(employee_id,work_mode) values('QA-2','Office'); raise exception 'Direct write accepted'; exception when insufficient_privilege then null; end;
  if jsonb_array_length(public.ems_attendance_read(31)->'sessions')<>2 then raise exception 'Read mismatch'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
do $$ begin
 if (select count(*) from public.ems_attendance_sessions)<>0 then raise exception 'Other employee leaked'; end if;
 if (select count(*) from public.ems_attendance_breaks)<>0 then raise exception 'Other employee breaks leaked'; end if;
 perform public.ems_attendance_command('checkin','Office');
 perform public.ems_attendance_command('checkout',null);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from public.ems_attendance_sessions)<>2 then raise exception 'Manager scope incorrect'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$ begin
 if (select count(*) from public.ems_attendance_sessions)<>3 then raise exception 'HR scope incorrect'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
do $$ begin
 if (select count(*) from public.ems_attendance_sessions)<>0 then raise exception 'Inactive employee leaked'; end if;
 begin perform public.ems_attendance_command('checkin','Office'); raise exception 'Inactive check-in accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000006',true);
do $$ begin
 if (select count(*) from public.ems_attendance_sessions)<>3 then raise exception 'Admin scope incorrect'; end if;
 begin perform public.ems_attendance_command('checkin','Office'); raise exception 'Unlinked admin check-in accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.ems_attendance_read(31); raise exception 'Anonymous access accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: sessions, duplicate checks, breaks, read scope, anonymous access, direct writes and inactive account' as result,
(select count(*) from public.ems_attendance_sessions) as persisted_fixture_sessions,
(select count(*) from auth.users) as persisted_fixture_users;
