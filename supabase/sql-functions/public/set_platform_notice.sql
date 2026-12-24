CREATE OR REPLACE FUNCTION public.set_platform_notice(p_text text, p_until timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(coalesce(p_text, '')) > 300 then raise exception 'notice too long' using errcode = '22023'; end if;
  update public.platform_settings set notice_text = trim(coalesce(p_text, '')), notice_until = p_until, updated_by = (select auth.uid()), updated_at = now() where singleton;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (null, (select auth.uid()), 'platform.notice_changed', jsonb_build_object('until', p_until, 'empty', trim(coalesce(p_text, '')) = ''));
end; $$;
