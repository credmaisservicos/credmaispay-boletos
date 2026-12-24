CREATE OR REPLACE FUNCTION public.finish_push_due_reminder(p_installment_id uuid, p_kind text, p_outcome text, p_error text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_kind not in ('due_1', 'due_3', 'due_7', 'due_today') or p_outcome not in ('sent', 'retry', 'failed', 'unknown') then
    raise exception 'invalid delivery outcome' using errcode = '22023';
  end if;
  update public.push_due_reminders r set
    status = case when p_outcome = 'retry' and r.attempt_count < 3 then 'retry'
      when p_outcome = 'retry' then 'failed' else p_outcome end,
    completed_at = case when p_outcome = 'retry' and r.attempt_count < 3 then null else now() end,
    next_attempt_at = case when p_outcome = 'retry' and r.attempt_count < 3 then now() + interval '15 minutes' end,
    last_error = case when p_outcome = 'sent' then null else left(coalesce(p_error, p_outcome), 80) end
  where r.installment_id = p_installment_id and r.kind = p_kind and r.status = 'sending';
  return found;
end; $$;
