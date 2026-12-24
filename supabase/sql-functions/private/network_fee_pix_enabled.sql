CREATE OR REPLACE FUNCTION private.network_fee_pix_enabled(p_root uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_root is not null and exists (
    select 1 from public.feature_flags f where f.key = 'network_fee_pix'
      and (f.state = 'on' or (f.state = 'pilot' and exists (
        select 1 from public.feature_flag_stores fs where fs.flag_key = f.key and fs.store_id = p_root
      )))
  );
$$;
