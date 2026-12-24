CREATE OR REPLACE FUNCTION public.store_approved_waiting_count() RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select count(*)
  from public.applications a
  join lateral (
    select d.valid_until
    from public.application_decisions d
    where d.application_id = a.id and d.action = 'approved'
    order by d.created_at desc, d.id desc
    limit 1
  ) approval on true
  where a.store_id = (select private.current_store_id()) and a.status = 'approved'
    and a.archived_at is null and a.discarded_at is null
    and approval.valid_until >= (now() at time zone 'America/Sao_Paulo')::date;
$$;
