CREATE OR REPLACE FUNCTION private.guard_sale_contract_asaas_operation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_kind text; v_target uuid; v_sale_id uuid;
begin
  if new.kind <> 'charge' or new.state not in ('creating','created','uncertain')
    or new.target_reference is null
    or new.target_reference !~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return new;
  end if;
  v_kind := split_part(new.target_reference, ':', 1);
  v_target := split_part(new.target_reference, ':', 2)::uuid;
  if v_kind='installment' then
    select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id where i.id=v_target for update of s;
  elsif v_kind='agreement_installment' then
    select s.id into v_sale_id from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id
      join public.sales s on s.id=a.sale_id where ai.id=v_target for update of s;
  else
    v_sale_id := v_target;
    perform 1 from public.sales where id=v_sale_id for update;
    if not found then v_sale_id := null; end if;
  end if;
  if v_sale_id is not null and not private.sale_contract_payment_allowed(v_sale_id) then
    raise exception 'sale contract acceptance required' using errcode = '22023';
  end if;
  return new;
end; $_$;
