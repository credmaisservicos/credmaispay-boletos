CREATE OR REPLACE FUNCTION private.record_customer_payoff_paid_product_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  select h.store_id into v_store
  from private.product_customer_app_pix_payoffs m
  join public.bank_charge_history h on h.charge_id=m.charge_id and h.target_kind='payoff' and h.target_id=m.payoff_id
  join public.sale_payoffs p on p.id=m.payoff_id and p.sale_id=m.sale_id and p.store_id=h.store_id
    and p.charge_id=m.charge_id and p.status='paid'
  where m.charge_id=new.charge_id;
  if found and private.credit_product_metrics_enabled(v_store) then
    perform private.insert_credit_product_event('customer.pix_paid','cliente',v_store,'system');
  end if;
  return null;
exception when query_canceled or others then
  -- This AFTER trigger leaves the settlement and webhook outcome outside the handler.
  return null;
end;
$$;
