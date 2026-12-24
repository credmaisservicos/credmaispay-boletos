CREATE OR REPLACE FUNCTION public.finish_notification_job(p_job_id uuid, p_success boolean, p_provider_message_id text DEFAULT NULL::text, p_error_code text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  update public.notification_jobs
  set status = case when p_success then 'sent' else 'failed' end,
      provider_message_id = case when p_success then left(p_provider_message_id, 240) else null end,
      last_error_code = case when p_success then null else left(coalesce(p_error_code, 'provider_error'), 100) end,
      sent_at = case when p_success then now() else null end,
      updated_at = now()
  where id = p_job_id and status = 'sending';
  if not found then raise exception 'notification job is not being processed' using errcode = '22023'; end if;
end;
$$;
