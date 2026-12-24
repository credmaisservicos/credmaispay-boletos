CREATE OR REPLACE FUNCTION public.store_terms_branch_sources(p_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(s.source||jsonb_build_object('source_sha256',s.source_sha256)
    order by s.source->>'name',s.store_id),'[]'::jsonb)
  from private.store_terms_branch_candidates(p_id) s where (select private.operator_can('admin'));
$$;
