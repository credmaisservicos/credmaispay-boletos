CREATE OR REPLACE FUNCTION private.set_sale_commission() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_app public.applications;
begin
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id;
  new.cash_price_cents:=v_app.proposed_cash_price_cents;
  if new.cash_price_cents is not null then
    if new.sale_amount_cents is distinct from v_app.proposed_sale_amount_cents then
      raise exception 'sale does not match the agreed customer price' using errcode='P0C01';
    end if;
    new.commission_rate_bps:=v_app.proposed_commission_rate_bps;
    new.commission_cents:=new.sale_amount_cents-new.cash_price_cents;
  else
    select coalesce(st.commission_rate_bps,s.commission_rate_bps,0) into new.commission_rate_bps
      from public.platform_settings s left join public.stores st on st.id=new.store_id where s.singleton;
    new.commission_rate_bps:=coalesce(new.commission_rate_bps,0);
    new.commission_cents:=round(new.sale_amount_cents::numeric*new.commission_rate_bps/10000)::bigint;
  end if;
  return new;
end;
$$;
