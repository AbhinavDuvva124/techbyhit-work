CREATE OR REPLACE FUNCTION public.ems_complete_initial_member(p_email text,p_auth_id uuid,p_role text,p_employee_id text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_member public.workspace_members%ROWTYPE;
BEGIN
  IF p_role NOT IN ('HR','Manager','Employee') OR p_email IS NULL OR p_email<>lower(trim(p_email)) THEN RETURN false; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(723483092);
  SELECT * INTO v_member FROM public.workspace_members WHERE email=p_email FOR UPDATE;
  IF NOT FOUND OR v_member.role<>p_role OR v_member.employee_id<>p_employee_id OR v_member.user_id IS NOT NULL THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=p_auth_id AND lower(email)=p_email AND email_confirmed_at IS NOT NULL) THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_state s CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(s.payload->'employees') e WHERE s.id=1 AND e->>'id'=p_employee_id AND lower(e->>'email')=p_email AND e->>'status'='Active') THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_members WHERE (employee_id=p_employee_id AND email<>p_email AND active=1) OR user_id='supabase:'||p_auth_id::text) THEN RETURN false; END IF;
  UPDATE public.workspace_members SET active=1,user_id='supabase:'||p_auth_id::text WHERE email=p_email AND user_id IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.workspace_audit(id,actor,action,time) VALUES (pg_catalog.gen_random_uuid()::text,p_email,'Completed initial password setup',pg_catalog.now());
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.ems_complete_initial_member(text,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ems_complete_initial_member(text,uuid,text,text) TO service_role;