CREATE OR REPLACE FUNCTION public.store_fee_batch_payment_context(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_root uuid := (select private.network_root_id());
  v_batch private.store_fee_batches;
begin
  if v_root is null or not (select private.recent_mfa(300)) then
    raise exception 'matrix administrator with recent verification required' using errcode = '42501';
  end if;
  select * into v_batch from private.store_fee_batches where id = p_id and root_store_id = v_root;
  if not found then raise exception 'grouped payment not found' using errcode = 'P0002'; end if;
  return private.store_fee_batch_summary(p_id) || jsonb_build_object('charge_id',v_batch.charge_id);
end;
$$;
