CREATE OR REPLACE FUNCTION private.unit_application_open(p_store text, p_application text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select exists (select 1 from public.applications a
    where a.id = case when p_application ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then p_application::uuid end and a.store_id::text = p_store and a.status in ('draft', 'needs_information')
      and (select private.unit_role(p_store)) is not null
      and ((select private.unit_can(p_store, 'propostas_unidade')) or a.created_by = (select auth.uid())))
$_$;
