CREATE OR REPLACE FUNCTION public.cancel_store_announcement(p_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.store_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'announcement already cancelled' using errcode = '22023'; end if;
  update public.store_announcements
  set cancelled_at = now(), cancelled_by = (select auth.uid()), notified_at = coalesce(notified_at, now())
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'announcement.cancelled', jsonb_build_object('announcement_id', p_id, 'title', v_row.title,
    'was_scheduled', v_row.notified_at is null, 'reason', trim(p_reason)));
end $$;
