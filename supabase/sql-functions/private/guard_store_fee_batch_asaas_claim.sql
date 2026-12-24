CREATE OR REPLACE FUNCTION private.guard_store_fee_batch_asaas_claim() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_batch private.store_fee_batches;
  v_fee_batch uuid;
  v_kind text := split_part(new.target_reference, ':', 1);
begin
  if new.kind <> 'charge' or new.state <> 'creating' or v_kind not in ('fee','fee_batch') then return new; end if;
  if v_kind = 'fee' then
    select network_batch_id into v_fee_batch from public.store_fees
      where id = split_part(new.target_reference, ':', 2)::uuid for update;
    if v_fee_batch is not null then
      raise exception 'grouped payment is active' using errcode = '55P03';
    end if;
    return new;
  end if;
  select * into v_batch from private.store_fee_batches
  where id = split_part(new.target_reference, ':', 2)::uuid for update;
  if not found or v_batch.state <> 'reserved' or v_batch.charge_id is not null
    or not private.network_fee_pix_enabled(v_batch.root_store_id)
    or new.store_id <> v_batch.root_store_id or new.amount_cents <> v_batch.amount_cents
    or new.billing_type is distinct from 'PIX'
    or exists (
      select 1 from public.asaas_operations op
      where op.target_reference = new.target_reference and op.environment <> new.environment
    ) then
    raise exception 'grouped payment unavailable for issuance' using errcode = '22023';
  end if;
  return new;
end;
$$;
