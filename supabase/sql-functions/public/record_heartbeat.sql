CREATE OR REPLACE FUNCTION public.record_heartbeat(p_job text, p_ok boolean, p_error text DEFAULT NULL::text, p_details jsonb DEFAULT NULL::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  insert into public.system_heartbeats (job, last_run_at, last_ok_at, last_error, details)
  values (p_job, now(), case when p_ok then now() end, case when p_ok then null else left(p_error, 200) end, coalesce(p_details, '{}'::jsonb))
  on conflict (job) do update set
    last_run_at = now(),
    last_ok_at = case when p_ok then now() else public.system_heartbeats.last_ok_at end,
    last_error = case when p_ok then null else left(p_error, 200) end,
    details = coalesce(p_details, '{}'::jsonb);
  if not p_ok then
    insert into public.system_heartbeat_failures (job, error) values (p_job, left(p_error, 200));
    delete from public.system_heartbeat_failures where id < (select min(id) from (select id from public.system_heartbeat_failures order by id desc limit 200) recent);
  end if;
end; $$;
