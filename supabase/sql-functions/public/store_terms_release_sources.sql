CREATE OR REPLACE FUNCTION public.store_terms_release_sources(p_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(s.source||jsonb_build_object('source_sha256',s.source_sha256)
    order by s.source->>'name',s.store_id) filter (where s.store_id is not null),'[]'::jsonb)
  from public.store_terms_publications p
  left join lateral private.store_terms_source_rows(p.effective_on) s on true
  where p.id=p_id and p.published_at is null and p.withdrawn_at is null and (select private.operator_can('admin'));
$$;
