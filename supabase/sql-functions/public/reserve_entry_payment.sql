CREATE OR REPLACE FUNCTION public.reserve_entry_payment(p_sale_id uuid, p_method text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_key_prefix text := 'entrada-' || p_sale_id::text || '-' || p_method || '-';
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_method is null or p_method not in ('customer_pix', 'store_pix', 'card', 'pix_auto') then
    raise exception 'invalid entry method' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if found and v_sale.status = 'active' and v_sale.entry_status = 'pending' and exists (
    select 1 from public.asaas_operations o
    where o.kind = 'charge' and o.target_reference = 'entry:' || p_sale_id::text
      and o.state in ('creating', 'uncertain', 'created')
      and (o.remote_id is null or v_sale.entry_charge_id is distinct from 'asaas:' || o.environment || ':' || o.remote_id)
      and (p_method = 'pix_auto' or left(o.operation_key, length(v_key_prefix)) <> v_key_prefix)
  ) then
    return jsonb_build_object('charge_pending', true);
  end if;
  return private.reserve_entry_payment_core(p_sale_id, p_method);
end; $$;
