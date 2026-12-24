CREATE OR REPLACE FUNCTION public.operator_finance_customer(p_customer_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_result jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  select jsonb_build_object('name', c.full_name, 'cpf', '***.***.***-' || right(c.cpf, 2), 'phone', c.phone,
    'customer_ids', ids.customer_ids, 'store_ids', ids.store_ids) into v_result
  from public.customers c
  cross join lateral (
    select jsonb_agg(x.id order by x.id) as customer_ids, jsonb_agg(distinct x.store_id) as store_ids
    from public.customers x where x.cpf = c.cpf
  ) ids where c.id = p_customer_id;
  return v_result;
end;
$$;
