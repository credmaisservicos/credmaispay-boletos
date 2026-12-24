CREATE OR REPLACE FUNCTION private.announcement_targets_store(p_audience text, p_segment text, p_store_id uuid, p_target uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_audience = 'all' or (p_audience = 'store' and p_store_id = p_target)
    or (p_audience = 'segment' and exists (select 1 from public.stores s where s.id = p_target and s.segment = p_segment))
$$;
