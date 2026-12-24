CREATE OR REPLACE FUNCTION private.settle_sale_payoff(p_payoff_id uuid, p_amount_cents bigint, p_paid_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_payoff public.sale_payoffs;
  v_sale public.sales;
  v_item jsonb;
begin
  select * into v_payoff from public.sale_payoffs where id = p_payoff_id for update;
  if v_payoff.status = 'paid' then return 'already_paid'; end if;
  select * into v_sale from public.sales where id = v_payoff.sale_id for update;
  if p_amount_cents < v_payoff.amount_cents then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
      jsonb_build_object('payoff_id', v_payoff.id, 'expected_cents', v_payoff.amount_cents, 'received_cents', p_amount_cents));
    return 'amount_below_payoff';
  end if;
  perform 1 from public.installments where sale_id = v_sale.id order by installment_number for update;
  if v_sale.status <> 'active'
    or (select array_agg(id order by installment_number) from public.installments
        where sale_id = v_sale.id and status not in ('paid', 'cancelled') and agreement_id is null) is distinct from v_payoff.installment_ids then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, null, 'payment.needs_review',
      jsonb_build_object('payoff_id', v_payoff.id, 'charge_id', v_payoff.charge_id, 'outcome', 'payoff_installments_changed', 'received_cents', p_amount_cents));
    return 'payoff_installments_changed';
  end if;
  for v_item in select value from jsonb_array_elements(v_payoff.items) loop
    perform private.settle_installment((v_item->>'installment_id')::uuid, p_paid_at, 'installment.paid', null,
      jsonb_build_object('method', 'bank', 'payoff_id', v_payoff.id, 'discount_cents', (v_item->>'discount_cents')::bigint));
    update public.installments
    set paid_amount_cents = nullif((v_item->>'pay_cents')::bigint, 0), late_charges_cents = (v_item->>'late_charges_cents')::bigint
    where id = (v_item->>'installment_id')::uuid;
  end loop;
  update public.sale_payoffs set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_amount_cents = p_amount_cents where id = v_payoff.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'payoff.paid',
    jsonb_build_object('payoff_id', v_payoff.id, 'sale_id', v_sale.id, 'amount_cents', v_payoff.amount_cents, 'discount_cents', v_payoff.discount_cents,
      'received_cents', p_amount_cents, 'installments', cardinality(v_payoff.installment_ids)));
  return 'payoff_paid';
end;
$$;
