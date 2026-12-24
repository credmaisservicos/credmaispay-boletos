CREATE OR REPLACE FUNCTION public.store_pending_actions(p_store_id uuid) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select count(*)::integer
  from public.applications a
  where a.store_id = p_store_id
    and (a.status = 'needs_information'
      or (a.status = 'approved' and (select d.valid_until from public.application_decisions d
            where d.application_id = a.id and d.action = 'approved' order by d.created_at desc limit 1)
          >= (now() at time zone 'America/Sao_Paulo')::date));
$$;
