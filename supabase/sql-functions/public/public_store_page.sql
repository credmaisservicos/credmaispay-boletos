CREATE OR REPLACE FUNCTION public.public_store_page(p_slug text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('name',s.name,'city',s.city,'state',s.state,'segment',s.segment,
    'whatsapp',coalesce(nullif(s.whatsapp,''),s.phone),'logo_path',s.logo_path,
    'max_installments',private.store_max_installments(s.id))
  from public.stores s where s.slug=lower(p_slug) and s.active;
$$;
