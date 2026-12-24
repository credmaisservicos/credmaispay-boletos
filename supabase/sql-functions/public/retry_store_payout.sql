CREATE OR REPLACE FUNCTION public.retry_store_payout(p_payout_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_payout public.store_payouts;
  v_batch public.store_payout_batches;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_payout from public.store_payouts where id = p_payout_id for update;
  if not found or v_payout.status <> 'failed' then
    raise exception 'payout cannot be retried' using errcode = '22023';
  end if;
  if v_payout.batch_id is not null then
    select * into v_batch from public.store_payout_batches where id = v_payout.batch_id for update;
    if v_batch.status = 'failed' then
      update public.store_payouts
      set batch_id = null, status = 'pending', last_error_code = null, key_generation = key_generation + 1
      where id = v_payout.id;
    else
      raise exception 'payout cannot be retried' using errcode = '22023';
    end if;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested',
      jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status, 'batch_id', v_batch.id, 'batch_status', v_batch.status));
    return;
  end if;
  update public.store_payouts
  set status = 'pending', last_error_code = null,
      key_generation = key_generation + case when v_payout.status = 'failed'
        and v_payout.last_error_code is distinct from 'asaas_transfer_absence_confirmed' then 1 else 0 end
  where id = v_payout.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested', jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status));
end;
$$;
