CREATE OR REPLACE FUNCTION private.settle_installment(p_installment_id uuid, p_paid_at timestamp with time zone, p_event_type text, p_actor uuid, p_details jsonb DEFAULT '{}'::jsonb) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_installment public.installments;
  v_sale public.sales;
  v_before bigint;
  v_upto bigint;
  v_share bigint;
begin
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  select * into v_sale from public.sales where id = v_installment.sale_id;
  update public.installments
  set status = 'paid', paid_at = coalesce(p_paid_at, now()),
      paid_method = case when p_details->>'method' in ('bank', 'manual') then p_details->>'method' end
  where id = v_installment.id;
  update public.notification_jobs set status = 'cancelled', updated_at = now()
  where installment_id = v_installment.id and status = 'scheduled';
  select r.before_cents, r.upto_cents into v_before, v_upto from private.installment_principal_range(v_installment.id) r;
  v_share := private.net_payout_cents(v_sale.id, v_sale.entry_cents + v_before, v_sale.entry_cents + v_upto);
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, installment_id, source, amount_cents, gross_cents, commission_cents)
    values (v_installment.store_id, v_sale.id, v_installment.id, 'installment', v_share, v_upto - v_before, greatest(v_upto - v_before - v_share, 0))
    on conflict do nothing;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_sale.application_id, p_actor, p_event_type,
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number,
      'payout_cents', v_share, 'commission_cents', greatest(v_upto - v_before - v_share, 0),
      'previous_status', v_installment.status) || coalesce(p_details, '{}'::jsonb));
  return v_share;
end;
$$;
