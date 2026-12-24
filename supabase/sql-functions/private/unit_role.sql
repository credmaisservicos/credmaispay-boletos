CREATE OR REPLACE FUNCTION private.unit_role(p_store text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select u.role from public.stores s
  cross join lateral private.account_store_units(s.id) u
  where s.id = case when p_store ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then p_store::uuid end and s.active
$_$;
