CREATE OR REPLACE FUNCTION public.charge_payer_context(p_reference text, p_store_pays_entry boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_sale public.sales;
  v_store uuid;
  v_kind text := split_part(p_reference, ':', 1);
  v_company jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_store_pays_entry and v_kind is distinct from 'entry' then return null; end if;
  if p_reference ~ '^fee_batch:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select s.id, jsonb_build_object('name',coalesce(s.legal_name,s.name),'document',coalesce(s.cnpj,s.owner_cpf),'email',s.email)
      into v_store,v_company
    from private.store_fee_batches b join public.stores s on s.id = b.root_store_id
    where b.id = split_part(p_reference, ':', 2)::uuid and b.state in ('reserved','issued') and s.active;
  elsif p_reference ~ '^(fee|topup):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if v_kind = 'fee' then
      select store_id into v_store from public.store_fees where id = split_part(p_reference, ':', 2)::uuid;
    else
      select store_id into v_store from public.store_credit_topups where id = split_part(p_reference, ':', 2)::uuid;
    end if;
  else
    select * into v_sale from public.sales where id = private.charge_target_sale(p_reference);
    if not found then return null; end if;
    v_store := v_sale.store_id;
    if v_sale.buyer_company is not null then
      if v_sale.status <> 'active' or not private.company_payment_allowed(v_sale.id) then return null; end if;
      if not coalesce(p_store_pays_entry, false) then
        v_company := jsonb_build_object(
          'name', v_sale.buyer_company->>'legal_name', 'document', v_sale.buyer_company->>'cnpj');
      end if;
    end if;
  end if;
  if v_store is null then return null; end if;
  return jsonb_build_object('store_id', v_store, 'company_payer', v_company);
end;
$_$;
