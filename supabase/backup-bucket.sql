-- Provision fixed private bucket idempotently; do not change an existing bucket's access policy.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('techbyhit-ems-private-backups','techbyhit-ems-private-backups',false,5000000,array['application/json'])
on conflict(id) do nothing;
select id,public,file_size_limit from storage.buckets where id='techbyhit-ems-private-backups';
