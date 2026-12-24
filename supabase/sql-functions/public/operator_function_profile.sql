CREATE OR REPLACE FUNCTION public.operator_function_profile() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('function',m.operator_function,'needs_mfa',(select public.operator_mfa_required()),
    'terms_required',(select private.mfa_satisfied()) and (select public.store_access_terms_required()))
  from public.user_memberships m where m.user_id=(select auth.uid()) and m.active and m.role='operator_function'
$$;
