CREATE OR REPLACE FUNCTION private.bureau_reuse_source(p_document text, p_items text[], p_days integer) RETURNS public.bureau_consultations
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select c.* from public.bureau_consultations c
  where p_days > 0 and c.document = p_document and c.status = 'concluido' and c.results is not null
    and jsonb_typeof(c.results) = 'array' and c.reused_from is null
    and c.finished_at > now() - make_interval(days => least(p_days, 90))
    and c.items @> p_items
    and not exists (
      select 1 from unnest(p_items) as wanted(code)
      where not exists (
        select 1 from jsonb_array_elements(c.results) r
        where r ->> 'item' = wanted.code and (r -> 'erro' is null or jsonb_typeof(r -> 'erro') = 'null' or r ->> 'erro' = '')))
  order by c.finished_at desc limit 1;
$$;
