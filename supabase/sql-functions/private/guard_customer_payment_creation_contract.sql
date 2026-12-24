CREATE OR REPLACE FUNCTION private.guard_customer_payment_creation_contract() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.kind not in ('entry','installment','payoff','boleto','bundle') then return new; end if;
  perform 1 from public.sales where id=new.sale_id for update;
  if not found or not private.sale_contract_payment_allowed(new.sale_id) then
    raise exception 'sale contract acceptance required' using errcode = '22023';
  end if;
  return new;
end; $$;
