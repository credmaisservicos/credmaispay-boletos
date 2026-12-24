CREATE OR REPLACE FUNCTION private.set_application_customer_price_commission() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_commission bigint;
begin
  if tg_op='UPDATE' then
    if old.status<>'draft' and (new.proposed_cash_price_cents is distinct from old.proposed_cash_price_cents
      or (old.proposed_cash_price_cents is not null and new.proposed_sale_amount_cents is distinct from old.proposed_sale_amount_cents)) then
      raise exception 'submitted customer price is fixed' using errcode='P0C01';
    end if;
    if new.proposed_cash_price_cents is not distinct from old.proposed_cash_price_cents
      and new.proposed_sale_amount_cents is not distinct from old.proposed_sale_amount_cents
      and new.store_id is not distinct from old.store_id then
      new.proposed_commission_rate_bps:=old.proposed_commission_rate_bps;
      return new;
    end if;
  end if;
  if new.proposed_cash_price_cents is null then
    new.proposed_commission_rate_bps:=null;
    return new;
  end if;
  if not exists(select 1 from private.store_commission_price_eligibility e where e.store_id=new.store_id)
    or not private.customer_price_contract_supported((select body from public.contract_templates order by version desc limit 1)) then
    raise exception 'customer price commission unavailable for unit' using errcode='P0C01';
  end if;
  select coalesce(st.commission_rate_bps,s.commission_rate_bps) into new.proposed_commission_rate_bps
    from public.stores st cross join public.platform_settings s where st.id=new.store_id and s.singleton;
  v_commission:=round(new.proposed_cash_price_cents::numeric*new.proposed_commission_rate_bps/10000)::bigint;
  if v_commission is null or v_commission<=0 or new.proposed_sale_amount_cents-new.proposed_cash_price_cents<>v_commission then
    raise exception 'customer price commission changed' using errcode='P0C01';
  end if;
  return new;
end;
$$;
