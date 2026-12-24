CREATE OR REPLACE FUNCTION public.notify_scheduled_announcements() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row record; v_store record; v_count integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in select * from public.store_announcements where notified_at is null and visible_from <= now() for update loop
    for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(v_row.audience, v_row.segment, v_row.store_id, s.id) loop
      perform private.notify_store(v_store.id, 'announcement.new', '/loja/comunicados', null, jsonb_build_object('title', left(v_row.title, 120)));
    end loop;
    update public.store_announcements set notified_at = now() where id = v_row.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $$;
