CREATE OR REPLACE FUNCTION public.update_store_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.store_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(trim(coalesce(p_body, ''))) not between 3 and 4000 then
    raise exception 'invalid announcement' using errcode = '22023';
  end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'announcement cancelled' using errcode = '22023'; end if;
  if p_visible_from is not null and (v_row.notified_at is not null or p_visible_from <= now()) then
    raise exception 'only a scheduled announcement can be rescheduled to the future' using errcode = '22023';
  end if;
  update public.store_announcements
  set title = trim(p_title), body = trim(p_body), visible_from = coalesce(p_visible_from, visible_from)
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'announcement.updated', jsonb_build_object('announcement_id', p_id,
    'before', jsonb_build_object('title', v_row.title, 'visible_from', v_row.visible_from)));
end $$;
