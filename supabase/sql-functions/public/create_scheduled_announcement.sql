CREATE OR REPLACE FUNCTION public.create_scheduled_announcement(p_title text, p_body text, p_audience text, p_segment text, p_store_id uuid, p_visible_from timestamp with time zone) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.operator_can('admin')) then
    raise exception 'admin access required to publish store announcements' using errcode = '42501';
  end if;
  if p_visible_from is null or p_visible_from <= now() then return public.create_announcement(p_title, p_body, p_audience, p_segment, p_store_id); end if;
  insert into public.store_announcements (title, body, audience, segment, store_id, created_by, visible_from, notified_at)
  values (trim(p_title), trim(p_body), p_audience, case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end, (select auth.uid()), p_visible_from, null)
  returning id into v_id;
  return v_id;
end; $$;
