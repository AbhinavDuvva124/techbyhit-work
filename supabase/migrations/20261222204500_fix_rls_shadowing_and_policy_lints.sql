-- TechbyHIT One EMS — Fix RLS column shadowing (a.employee_id = a.employee_id) and split overlapping FOR ALL policies
-- Additive/idempotent fix; zero permission weakening.

DROP POLICY IF EXISTS ems_lalloc_read ON public.ems_leave_allocations;
CREATE POLICY ems_lalloc_read ON public.ems_leave_allocations FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR') or ems_leave_allocations.employee_id = a.employee_id));

DROP POLICY IF EXISTS ems_lled_read ON public.ems_leave_balance_ledger;
CREATE POLICY ems_lled_read ON public.ems_leave_balance_ledger FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR') or ems_leave_balance_ledger.employee_id = a.employee_id));

DROP POLICY IF EXISTS ems_lbal_read ON public.ems_leave_balances;
CREATE POLICY ems_lbal_read ON public.ems_leave_balances FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR','Manager') or ems_leave_balances.employee_id = a.employee_id));

DROP POLICY IF EXISTS ems_lreq_read ON public.ems_leave_requests;
CREATE POLICY ems_lreq_read ON public.ems_leave_requests FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR','Manager') or ems_leave_requests.employee_id = a.employee_id));

DROP POLICY IF EXISTS ems_lreq_ins ON public.ems_leave_requests;
CREATE POLICY ems_lreq_ins ON public.ems_leave_requests FOR INSERT TO authenticated
  WITH CHECK (exists(select 1 from ems_private.actor() a where a.employee_id is not null and ems_leave_requests.employee_id = a.employee_id));

DROP POLICY IF EXISTS ems_perf_read ON public.ems_performance;
CREATE POLICY ems_perf_read ON public.ems_performance FOR SELECT TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','HR','Manager') or ems_performance.employee_id = a.employee_id));

DROP POLICY IF EXISTS ems_task_time_rw ON public.ems_task_time_logs;
CREATE POLICY ems_task_time_rw ON public.ems_task_time_logs FOR ALL TO authenticated
  USING (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager','HR') or ems_task_time_logs.employee_id = a.employee_id))
  WITH CHECK (exists(select 1 from ems_private.actor() a where a.role in ('Admin','Manager') or ems_task_time_logs.employee_id = a.employee_id));

-- Drop duplicate notification index & add covering FK indexes
DROP INDEX IF EXISTS public.idx_ems_notif_recipient;

DO $$
DECLARE
  rec record;
  idx_name text;
BEGIN
  FOR rec IN
    SELECT con.conname, ns.nspname AS schema_name, tbl.relname AS table_name, array_agg(att.attname ORDER BY u.ord) AS cols
    FROM pg_constraint con
    JOIN pg_class tbl ON tbl.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    CROSS JOIN unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = u.attnum
    WHERE con.contype = 'f' AND ns.nspname = 'public'
      AND NOT EXISTS (
        SELECT 1 FROM pg_index i WHERE i.indrelid = con.conrelid AND i.indisvalid
          AND (i.indkey::int2[])[0:array_length(con.conkey,1)-1] = con.conkey
      )
    GROUP BY con.conname, ns.nspname, tbl.relname, con.oid
  LOOP
    idx_name := left('idx_fk_' || rec.table_name || '_' || array_to_string(rec.cols, '_'), 63);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I.%I (%s)', idx_name, rec.schema_name, rec.table_name, (SELECT string_agg(quote_ident(c), ', ') FROM unnest(rec.cols) c));
  END LOOP;
END $$;

-- Split overlapping FOR ALL policies into INSERT/UPDATE/DELETE
DO $$
DECLARE
  rec record;
  pol_base text;
BEGIN
  FOR rec IN
    SELECT p.tablename, p.policyname, p.qual, p.with_check
    FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.cmd = 'ALL'
      AND EXISTS (SELECT 1 FROM pg_policies s WHERE s.schemaname = 'public' AND s.tablename = p.tablename AND s.cmd = 'SELECT')
  LOOP
    pol_base := left(rec.policyname, 55);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', rec.policyname, rec.tablename);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', pol_base || '_ins', rec.tablename, coalesce(rec.with_check, rec.qual, 'false'));
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', pol_base || '_upd', rec.tablename, coalesce(rec.qual, 'false'), coalesce(rec.with_check, rec.qual, 'false'));
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (%s)', pol_base || '_del', rec.tablename, coalesce(rec.qual, 'false'));
  END LOOP;
END $$;
