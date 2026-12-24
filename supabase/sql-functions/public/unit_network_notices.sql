CREATE OR REPLACE FUNCTION public.unit_network_notices() RETURNS TABLE(id uuid, title text, body text, created_at timestamp with time zone, read_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select n.id, n.title, n.body, n.created_at,
    (select r.read_at from public.network_notice_reads r where r.notice_id = n.id and r.user_id = (select auth.uid())
      and r.store_id = (select private.current_store_id()))
  from public.network_notices n
  where (select private.current_store_id()) is not null and n.archived_at is null
    and (select private.current_store_id()) = any(n.store_ids)
  order by n.created_at desc, n.id limit 50
$$;
