CREATE OR REPLACE FUNCTION public.operator_mfa_required() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select auth.jwt()->>'aal'),'')<>'aal2'
    and exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid())
      and m.role in ('operator','operator_function') and m.active)
$$;
