CREATE OR REPLACE FUNCTION public.create_announcement(p_title text, p_body text, p_audience text, p_segment text, p_store_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; v_store record;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.operator_can('admin')) then
    raise exception 'admin access required to publish store announcements' using errcode = '42501';
  end if;
  insert into public.store_announcements (title, body, audience, segment, store_id, created_by)
  values (trim(p_title), trim(p_body), p_audience, case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end, (select auth.uid()))
  returning id into v_id;
  for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(p_audience, p_segment, p_store_id, s.id) loop
    perform private.notify_store(v_store.id, 'announcement.new', '/loja/comunicados', null, jsonb_build_object('title', left(trim(p_title), 120)));
  end loop;
  return v_id;
end; $$;
