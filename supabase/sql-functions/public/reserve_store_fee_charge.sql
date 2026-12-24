CREATE OR REPLACE FUNCTION public.reserve_store_fee_charge(p_id uuid, p_expected_amount bigint, p_previous_charge text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_fee public.store_fees;
begin
  if not ((select private.operator_can('finance')) or (select private.store_can('mensalidade_pagar'))) then
    raise exception 'finance required' using errcode = '42501';
  end if;
  select * into v_fee from public.store_fees where id = p_id
    and ((select private.operator_can('finance')) or store_id = (select private.current_store_id())) for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('finance')) or (v_fee.store_id = (select private.current_store_id())
    and (select private.store_can('mensalidade_pagar')))) then raise exception 'finance required' using errcode = '42501'; end if;
  if v_fee.network_batch_id is not null then raise exception 'grouped payment is active' using errcode = '55P03'; end if;
  if v_fee.status <> 'open' or v_fee.amount_cents is distinct from p_expected_amount
    or v_fee.charge_id is distinct from p_previous_charge
    or (v_fee.charge_id is not null and v_fee.charge_expires_at > now()) then
    raise exception 'fee changed or charge active' using errcode = '22023';
  end if;
  update public.store_fees set charge_requested_at = coalesce(charge_requested_at, now()) where id = p_id;
  if v_fee.charge_requested_at is null then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_fee.store_id,(select auth.uid()),'fee.charge_requested',jsonb_build_object('fee_id',p_id,'amount_cents',v_fee.amount_cents));
  end if;
end;
$$;
