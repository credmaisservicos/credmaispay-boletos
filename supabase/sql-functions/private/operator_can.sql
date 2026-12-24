CREATE OR REPLACE FUNCTION private.operator_can(p_permission text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'operator'
      and (m.operator_role = 'admin'
        or (p_permission = 'credit' and m.operator_role = 'analyst')
        or (p_permission = 'finance' and m.operator_role = 'finance'))
  ) and (select private.mfa_satisfied())
$$;
