-- A timeout can mean WhatsApp accepted the reminder; keep that outcome terminal until reconciled.
create or replace function public.retry_notification_job(p_job_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_job public.notification_jobs; v_application_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_job from public.notification_jobs where id = p_job_id for update;
  if not found then raise exception 'notification job not found' using errcode = 'P0002'; end if;
  if v_job.status <> 'failed' or v_job.last_error_code is not distinct from 'delivery_result_unknown' then
    raise exception 'only confirmed failed jobs can be retried' using errcode = '22023';
  end if;
  select s.application_id into v_application_id
  from public.installments i join public.sales s on s.id = i.sale_id and s.store_id = i.store_id
  where i.id = v_job.installment_id and i.store_id = v_job.store_id;
  update public.notification_jobs set status = 'scheduled', attempts = 0, last_error_code = null, updated_at = now() where id = p_job_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_job.store_id, v_application_id, (select auth.uid()), 'notification.retry_requested', jsonb_build_object('channel', v_job.channel, 'job_id', v_job.id));
end; $$;
revoke all on function public.retry_notification_job(uuid) from public, anon;
grant execute on function public.retry_notification_job(uuid) to authenticated;
