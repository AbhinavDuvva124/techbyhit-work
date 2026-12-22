begin;
create table public.workspace_state (
 id integer primary key check(id=1),
 revision bigint not null default 0 check(revision>=0),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 change_id text not null default '',
 updated_at timestamptz not null default now()
);
create table public.workspace_members (
 email text primary key check(email=lower(trim(email))),
 user_id text unique,
 role text not null check(role in ('HR','Manager','Employee')),
 employee_id text not null,
 active integer not null default 1 check(active in (0,1))
);
create unique index workspace_members_active_employee_idx on public.workspace_members(employee_id) where active=1;
create table public.workspace_audit (
 id text primary key,
 actor text not null,
 action text not null,
 time timestamptz not null
);
create index workspace_audit_time_idx on public.workspace_audit(time desc);
create table public.workspace_invitations (
 id text primary key,
 email text not null check(email=lower(trim(email))),
 employee_id text not null,
 role text not null check(role in ('HR','Manager','Employee')),
 token_hash text not null unique,
 created_at timestamptz not null,
 expires_at timestamptz not null check(expires_at>created_at),
 accepted_at timestamptz,
 accepted_user_id text,
 revoked_at timestamptz
);
create index workspace_invitations_created_idx on public.workspace_invitations(created_at desc);
create index workspace_invitations_pending_email_idx on public.workspace_invitations(email) where accepted_at is null and revoked_at is null;
create index workspace_invitations_pending_employee_idx on public.workspace_invitations(employee_id) where accepted_at is null and revoked_at is null;
create table public.workspace_backups (
 id text primary key,
 created_at timestamptz not null,
 source text not null,
 revision bigint not null check(revision>=0),
 object_key text,
 size_bytes bigint not null default 0 check(size_bytes>=0),
 status text not null check(status in ('Completed','Failed'))
);
create index workspace_backups_created_idx on public.workspace_backups(created_at desc);
create table public.workspace_snapshots (
 id text primary key,
 created_at timestamptz not null default now(),
 revision bigint not null check(revision>=0),
 payload jsonb not null check(jsonb_typeof(payload)='object')
);
create index workspace_snapshots_created_idx on public.workspace_snapshots(created_at desc);
alter table public.workspace_state enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_audit enable row level security;
alter table public.workspace_invitations enable row level security;
alter table public.workspace_backups enable row level security;
alter table public.workspace_snapshots enable row level security;
revoke all privileges on table public.workspace_state,public.workspace_members,public.workspace_audit,public.workspace_invitations,public.workspace_backups,public.workspace_snapshots from public,anon,authenticated;
grant select,insert,update,delete on table public.workspace_state,public.workspace_members,public.workspace_audit,public.workspace_invitations,public.workspace_backups,public.workspace_snapshots to service_role;
comment on table public.workspace_state is 'TechbyHIT EMS server-only workspace state; existing application authorization remains required.';
comment on table public.workspace_snapshots is 'Optional private secondary snapshots; no live synchronization is enabled by this schema.';
commit;