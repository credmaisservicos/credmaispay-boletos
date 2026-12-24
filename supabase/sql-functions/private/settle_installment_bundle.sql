CREATE OR REPLACE FUNCTION private.settle_installment_bundle(p_bundle_id uuid, p_amount_cents bigint, p_paid_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_bundle public.installment_bundles;
  v_sale public.sales;
  v_item jsonb;
begin
  select * into v_bundle from public.installment_bundles where id = p_bundle_id for update;
  if v_bundle.status = 'paid' then return 'already_paid'; end if;
  select * into v_sale from public.sales where id = v_bundle.sale_id for update;
  if p_amount_cents < v_bundle.amount_cents then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
      jsonb_build_object('bundle_id', v_bundle.id, 'expected_cents', v_bundle.amount_cents, 'received_cents', p_amount_cents));
    return 'amount_below_bundle';
  end if;
  perform 1 from public.installments where id = any(v_bundle.installment_ids) order by installment_number for update;
  if v_sale.status <> 'active'
    or (select count(*) from public.installments
        where id = any(v_bundle.installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled') and agreement_id is null)
       <> cardinality(v_bundle.installment_ids) then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.needs_review',
      jsonb_build_object('bundle_id', v_bundle.id, 'charge_id', v_bundle.charge_id, 'outcome', 'bundle_installments_changed', 'received_cents', p_amount_cents));
    return 'bundle_installments_changed';
  end if;
  for v_item in select value from jsonb_array_elements(v_bundle.items) loop
    perform private.settle_installment((v_item->>'installment_id')::uuid, p_paid_at, 'installment.paid', null,
      jsonb_build_object('method', 'bank', 'bundle_id', v_bundle.id));
    update public.installments
    set paid_amount_cents = (v_item->>'pay_cents')::bigint, late_charges_cents = (v_item->>'late_charges_cents')::bigint
    where id = (v_item->>'installment_id')::uuid;
  end loop;
  update public.installment_bundles set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_amount_cents = p_amount_cents where id = v_bundle.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'bundle.paid',
    jsonb_build_object('bundle_id', v_bundle.id, 'sale_id', v_sale.id, 'amount_cents', v_bundle.amount_cents, 'received_cents', p_amount_cents,
      'installments', cardinality(v_bundle.installment_ids)));
  return 'bundle_paid';
end;
$$;
