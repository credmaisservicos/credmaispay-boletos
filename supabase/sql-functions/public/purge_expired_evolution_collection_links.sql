CREATE OR REPLACE FUNCTION public.purge_expired_evolution_collection_links(p_limit integer DEFAULT 200) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid limit' using errcode = '22023'; end if;
  delete from private.evolution_collection_links where id in (
    select id from private.evolution_collection_links where expires_at <= now()
    order by expires_at,id limit p_limit for update skip locked
  );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
