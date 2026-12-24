CREATE OR REPLACE FUNCTION private.set_store_fees_with_setup(p_store_id uuid, p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000)
    or (p_monthly_fee_cents is not null and p_monthly_fee_cents < 0)
    or (p_setup_fee_cents is not null and p_setup_fee_cents not between 0 and 10000000) then
    raise exception 'invalid value' using errcode = '22023';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  if v_store.commission_rate_bps is not distinct from p_commission_rate_bps
    and v_store.monthly_fee_cents is not distinct from p_monthly_fee_cents
    and v_store.setup_fee_cents is not distinct from p_setup_fee_cents then return; end if;
  update public.stores set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
    setup_fee_cents = p_setup_fee_cents,
    monthly_fee_since = case when v_store.monthly_fee_cents is distinct from p_monthly_fee_cents
      then (now() at time zone 'America/Sao_Paulo')::date else monthly_fee_since end
  where id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.fees_changed', jsonb_build_object(
    'commission_from', v_store.commission_rate_bps, 'commission_to', p_commission_rate_bps,
    'monthly_fee_from', v_store.monthly_fee_cents, 'monthly_fee_to', p_monthly_fee_cents,
    'setup_fee_from', v_store.setup_fee_cents, 'setup_fee_to', p_setup_fee_cents));
end; $$;
