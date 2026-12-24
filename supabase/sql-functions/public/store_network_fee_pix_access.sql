CREATE OR REPLACE FUNCTION public.store_network_fee_pix_access() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.network_fee_pix_enabled(r.id) or exists (
    select 1 from private.store_fee_batches b where b.root_store_id = r.id and b.state in ('reserved','issued')
  )
  from (select private.network_root_id() as id) r
$$;
