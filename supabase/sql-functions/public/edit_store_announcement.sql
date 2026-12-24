CREATE OR REPLACE FUNCTION public.edit_store_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamp with time zone, p_audience text, p_segment text, p_store_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.store_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'cancelled announcement' using errcode = '22023'; end if;
  if p_audience is not null and (v_row.notified_at is not null or v_row.visible_from <= now()) then raise exception 'audience already published' using errcode = '22023'; end if;
  perform public.update_store_announcement(p_id, p_title, p_body, p_visible_from);
  if p_audience is not null then
    update public.store_announcements set audience = p_audience, segment = case when p_audience = 'segment' then p_segment end,
      store_id = case when p_audience = 'store' then p_store_id end where id = p_id;
  end if;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, actor_id) values('announcement', p_id::text, 'updated', to_jsonb(v_row), (select auth.uid()));
end; $$;
