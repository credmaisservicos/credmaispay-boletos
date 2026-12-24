CREATE OR REPLACE FUNCTION public.store_owner_mfa_required() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select auth.jwt()->>'aal'),'')<>'aal2' and (select private.store_account_requires_mfa());
$$;
