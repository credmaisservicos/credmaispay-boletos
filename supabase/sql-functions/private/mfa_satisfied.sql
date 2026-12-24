CREATE OR REPLACE FUNCTION private.mfa_satisfied() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select auth.jwt()->>'aal'), '') = 'aal2'
    or (
      not exists(select 1 from public.user_memberships m where m.user_id = (select auth.uid())
        and m.role in ('operator', 'operator_function') and m.active)
      and not (select private.store_account_requires_mfa())
      and not exists(select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified')
    )
$$;
