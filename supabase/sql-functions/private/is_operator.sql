CREATE OR REPLACE FUNCTION private.is_operator() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.user_memberships as m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'operator'
  ) and (select private.mfa_satisfied())
$$;
