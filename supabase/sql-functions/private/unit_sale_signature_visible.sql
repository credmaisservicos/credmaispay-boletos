CREATE OR REPLACE FUNCTION private.unit_sale_signature_visible(p_store text, p_sale text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select exists (select 1 from public.sales s
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    where s.id = case when p_sale ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_sale::uuid end
      and s.store_id::text = p_store and s.status <> 'cancelled' and (select private.unit_role(p_store)) is not null
      and ((select private.unit_can(p_store, 'propostas_unidade')) or a.created_by = (select auth.uid())))
$_$;
