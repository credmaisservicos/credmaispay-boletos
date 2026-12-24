CREATE OR REPLACE FUNCTION public.finish_store_payout_batch(p_batch_id uuid, p_outcome text, p_transfer_id text DEFAULT NULL::text, p_error_code text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_pending public.pending_payout_events;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_outcome not in ('completed', 'processing', 'failed') then
    raise exception 'invalid payout outcome' using errcode = '22023';
  end if;
  update public.store_payout_batches
  set status = p_outcome,
      provider_transfer_id = coalesce(p_transfer_id, provider_transfer_id),
      last_error_code = left(p_error_code, 80),
      completed_at = case when p_outcome = 'completed' then now() else completed_at end
  where id = p_batch_id and status = 'processing';
  if not found then raise exception 'batch not processing' using errcode = 'P0002'; end if;

  if p_outcome = 'processing' and p_transfer_id is not null then
    delete from public.pending_payout_events where transfer_id = p_transfer_id returning * into v_pending;
    if found then
      update public.store_payout_batches
      set status = case when v_pending.success then 'completed' else 'failed' end,
          completed_at = case when v_pending.success then now() else null end,
          last_error_code = case when v_pending.success then null else coalesce(v_pending.error_code, 'payout_failed') end
      where id = p_batch_id;
    end if;
  end if;
  perform private.apply_payout_batch_status(p_batch_id);
end;
$$;
