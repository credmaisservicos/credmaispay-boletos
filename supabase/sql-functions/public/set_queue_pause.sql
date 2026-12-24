CREATE OR REPLACE FUNCTION public.set_queue_pause(p_minutes integer, p_message text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings set queue_paused_until = case when coalesce(p_minutes, 0) > 0 then now() + make_interval(mins => least(p_minutes, 600)) end,
    queue_pause_message = case when coalesce(p_minutes, 0) > 0 then nullif(left(trim(coalesce(p_message, '')), 200), '') end where singleton;
end; $$;
