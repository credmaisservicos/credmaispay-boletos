CREATE OR REPLACE FUNCTION public.network_notices_overview(p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_root uuid := (select private.network_root_id()); v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
begin
  if v_root is null or not exists (select 1 from private.network_units()) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  return jsonb_build_object('page', v_page, 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'id', n.id, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'archived_at', n.archived_at,
      'targets', (select jsonb_agg(jsonb_build_object('store_id', t, 'read_at',
          (select min(r.read_at) from public.network_notice_reads r where r.notice_id = n.id and r.store_id = t)) order by t)
        from unnest(n.store_ids) t)
    ) order by n.created_at desc, n.id)
    from (select * from public.network_notices where root_store_id = v_root order by created_at desc, id limit 20 offset (v_page - 1) * 20) n), '[]'::jsonb));
end; $$;
