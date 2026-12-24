CREATE OR REPLACE FUNCTION public.flag_payment_review(p_charge_id text, p_outcome text, p_amount_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_application uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select h.store_id, coalesce(installment_sale.application_id, entry_sale.application_id)
    into v_store, v_application
  from public.bank_charge_history h
  left join public.installments i on h.target_kind = 'installment' and i.id = h.target_id
  left join public.sales installment_sale on installment_sale.id = i.sale_id
  left join public.sales entry_sale on h.target_kind = 'entry' and entry_sale.id = h.target_id
  where h.charge_id = p_charge_id;
  if v_store is null then
    select o.store_id into v_store from public.asaas_operations o
    where o.environment = split_part(p_charge_id, ':', 2) and o.remote_id = split_part(p_charge_id, ':', 3)
      and o.kind = 'charge'
    order by o.created_at desc, o.id desc limit 1;
  end if;
  if v_store is not null then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_store, v_application, null, 'payment.needs_review',
      jsonb_build_object('charge_id', p_charge_id, 'outcome', left(p_outcome, 60), 'received_cents', p_amount_cents));
  end if;
end; $$;
