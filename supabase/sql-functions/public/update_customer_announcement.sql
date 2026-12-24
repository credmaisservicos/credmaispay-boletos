CREATE OR REPLACE FUNCTION public.update_customer_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamp with time zone, p_visible_until timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.customer_announcements;
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(trim(coalesce(p_body, ''))) not between 3 and 1500
    or p_visible_from is null or (p_visible_until is not null and p_visible_until <= p_visible_from) then
    raise exception 'invalid announcement' using errcode = '22023';
  end if;
  select * into v_row from public.customer_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  update public.customer_announcements
  set title = trim(p_title), body = trim(p_body), visible_from = p_visible_from, visible_until = p_visible_until
  where id = p_id;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'customer_announcement.updated', jsonb_build_object('id', p_id,
    'before', jsonb_build_object('title', v_row.title, 'visible_from', v_row.visible_from, 'visible_until', v_row.visible_until)));
end $$;
