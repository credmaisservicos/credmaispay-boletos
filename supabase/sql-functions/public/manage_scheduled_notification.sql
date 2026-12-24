CREATE OR REPLACE FUNCTION public.manage_scheduled_notification(p_id uuid, p_cancel boolean, p_scheduled_on date, p_previous_on date, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_job public.notification_jobs; v_app uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if p_cancel is null or length(trim(coalesce(p_reason, ''))) not between 3 and 300
    or (not p_cancel and (p_scheduled_on is null or p_scheduled_on < (now() at time zone 'America/Sao_Paulo')::date
      or p_scheduled_on > (now() at time zone 'America/Sao_Paulo')::date + 365)) then raise exception 'invalid schedule' using errcode = '22023'; end if;
  select * into v_job from public.notification_jobs where id = p_id for update;
  if not found or v_job.status <> 'scheduled' or v_job.scheduled_on is distinct from p_previous_on
    or (not p_cancel and v_job.scheduled_on = p_scheduled_on) then raise exception 'job changed or already claimed' using errcode = '22023'; end if;
  if v_job.last_error_code = 'delivery_result_unknown' or v_job.sent_at is not null or v_job.provider_message_id is not null then raise exception 'unknown delivery requires provider check' using errcode = '22023'; end if;
  select s.application_id into v_app from public.sales s
  left join public.installments i on i.sale_id = s.id and i.store_id = s.store_id and i.id = v_job.installment_id
  left join public.agreements a on a.sale_id = s.id and a.store_id = s.store_id
  left join public.agreement_installments ai on ai.agreement_id = a.id and ai.store_id = a.store_id and ai.id = v_job.agreement_installment_id
  where s.store_id = v_job.store_id and s.status = 'active'
    and ((i.id is not null and i.status not in ('paid', 'cancelled')) or (ai.id is not null and ai.status = 'open' and a.status = 'active')) limit 1;
  if not p_cancel and v_app is null then raise exception 'debt not open' using errcode = '22023'; end if;
  update public.notification_jobs set status = case when p_cancel then 'cancelled' else 'scheduled' end,
    scheduled_on = case when p_cancel then scheduled_on else p_scheduled_on end, updated_at = now() where id = p_id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_job.store_id, v_app, (select auth.uid()), case when p_cancel then 'notification.cancelled' else 'notification.rescheduled' end,
    jsonb_build_object('job_id', p_id, 'previous_on', v_job.scheduled_on, 'scheduled_on', p_scheduled_on, 'attempts', v_job.attempts, 'reason', trim(p_reason)));
end $$;
