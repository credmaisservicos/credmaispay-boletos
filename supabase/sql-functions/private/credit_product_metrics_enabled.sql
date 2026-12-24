CREATE OR REPLACE FUNCTION private.credit_product_metrics_enabled(p_store uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.feature_flags f join public.stores s on s.id=p_store and s.active
    where f.key='metricas_de_uso' and (f.state='on' or (f.state='pilot' and exists(
      select 1 from public.feature_flag_stores u where u.flag_key=f.key and u.store_id=s.id))));
$$;
