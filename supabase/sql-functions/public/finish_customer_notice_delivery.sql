CREATE OR REPLACE FUNCTION public.finish_customer_notice_delivery(p_notice_id uuid, p_channel text, p_outcome text, p_error text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_status text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channel not in ('push', 'whatsapp') or p_outcome not in ('sent', 'retry', 'failed', 'unknown') then
    raise exception 'invalid delivery outcome' using errcode = '22023';
  end if;
  v_status := case when p_outcome = 'retry' then 'retry' when p_outcome in ('sent', 'unknown') then p_outcome else 'failed' end;
  update public.customer_notice_deliveries d set
    status = case when p_outcome = 'retry' and d.attempt_count >= 3 then 'failed' else v_status end,
    completed_at = case when p_outcome = 'retry' and d.attempt_count < 3 then null else now() end,
    next_attempt_at = case when p_outcome = 'retry' and d.attempt_count < 3 then now() + interval '15 minutes' end,
    last_error = case when p_outcome = 'sent' then null else left(coalesce(p_error, p_outcome), 80) end
  where d.notice_id = p_notice_id and d.channel = p_channel and d.status = 'sending';
  if not found then return false; end if;
  update public.customer_notices n set delivered_at = now()
  where n.id = p_notice_id and not exists (
    select 1 from public.customer_notice_deliveries d where d.notice_id = n.id and d.status in ('pending', 'sending', 'retry')
  );
  return true;
end; $$;
