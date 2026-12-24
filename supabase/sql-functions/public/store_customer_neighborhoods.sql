CREATE OR REPLACE FUNCTION public.store_customer_neighborhoods(p_store_id uuid) RETURNS TABLE(neighborhood text)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select min(trim(c.neighborhood))
  from public.customers c
  where c.store_id = p_store_id and trim(coalesce(c.neighborhood, '')) <> ''
  group by lower(trim(c.neighborhood))
  order by 1
  limit 500;
$$;
