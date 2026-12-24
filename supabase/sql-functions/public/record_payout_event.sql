CREATE OR REPLACE FUNCTION public.record_payout_event(p_provider text, p_event_id text, p_transfer_id text, p_success boolean, p_error_code text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_event_id uuid;
  v_payout public.store_payouts;
  v_batch public.store_payout_batches;
  v_outcome text;
begin
  insert into public.provider_webhook_events (provider, event_id)
  values (p_provider, p_event_id)
  on conflict (provider, event_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then return 'duplicate'; end if;

  select * into v_payout from public.store_payouts where provider_transfer_id = p_transfer_id for update;
  if not found then
    select * into v_batch from public.store_payout_batches where provider_transfer_id = p_transfer_id for update;
    if not found then
      insert into public.pending_payout_events (transfer_id, success, error_code)
      values (p_transfer_id, p_success, left(p_error_code, 80))
      on conflict (transfer_id) do update set success = excluded.success, error_code = excluded.error_code, received_at = now();
      v_outcome := 'pending_transfer_match';
    elsif v_batch.status = 'completed' then
      v_outcome := 'already_completed';
    elsif p_success then
      update public.store_payout_batches set status = 'completed', completed_at = now(), last_error_code = null where id = v_batch.id;
      perform private.apply_payout_batch_status(v_batch.id);
      v_outcome := 'batch_completed';
    else
      update public.store_payout_batches set status = 'failed', last_error_code = left(coalesce(p_error_code, 'payout_failed'), 80) where id = v_batch.id;
      perform private.apply_payout_batch_status(v_batch.id);
      v_outcome := 'batch_failed';
    end if;
  elsif v_payout.status = 'completed' then
    v_outcome := 'already_completed';
  elsif p_success then
    update public.store_payouts set status = 'completed', completed_at = now(), last_error_code = null where id = v_payout.id;
    v_outcome := 'payout_completed';
  else
    update public.store_payouts set status = 'failed', last_error_code = left(coalesce(p_error_code, 'payout_failed'), 80) where id = v_payout.id;
    v_outcome := 'payout_failed';
  end if;

  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_event_id;
  return v_outcome;
end;
$$;
