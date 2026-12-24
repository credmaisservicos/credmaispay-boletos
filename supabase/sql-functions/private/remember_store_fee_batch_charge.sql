CREATE OR REPLACE FUNCTION private.remember_store_fee_batch_charge(p_batch_id uuid, p_operation public.asaas_operations) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_batch private.store_fee_batches;
  v_charge text := 'asaas:' || p_operation.environment || ':' || p_operation.remote_id;
begin
  select * into v_batch from private.store_fee_batches where id = p_batch_id for update;
  if not found or v_batch.root_store_id <> p_operation.store_id or v_batch.amount_cents <> p_operation.amount_cents
    or p_operation.billing_type is distinct from 'PIX'
    or (v_batch.state = 'closed' and v_batch.charge_id is null)
    or (v_batch.charge_id is not null and v_batch.charge_id <> v_charge) then
    raise exception 'charge does not match the grouped payment' using errcode = '22023';
  end if;
  if v_batch.charge_id is null then
    update private.store_fee_batches set charge_id = v_charge where id = p_batch_id;
  end if;
  perform private.remember_bank_charge(v_charge,'fee_batch',p_batch_id,v_batch.root_store_id,v_batch.amount_cents,null);
end;
$$;
