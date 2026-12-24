CREATE OR REPLACE FUNCTION private.feature_enabled(p_key text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.feature_flags f
    cross join (select private.current_store_id() as id) u
    where f.key=p_key and u.id is not null and (f.state='on' or (f.state='pilot' and exists (
      select 1 from public.feature_flag_stores fs where fs.flag_key=f.key and fs.store_id=u.id
    )))
  );
$$;
