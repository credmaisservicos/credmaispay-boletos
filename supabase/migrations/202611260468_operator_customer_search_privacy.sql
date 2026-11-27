create function public.operator_search_customers(p_search text)
returns table (id uuid, store_id uuid, full_name text, cpf text, phone text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_name text := btrim(regexp_replace(left(coalesce(p_search, ''), 100), '[%_,()]', ' ', 'g'));
  v_digits text := regexp_replace(v_name, '\D', '', 'g');
  v_read_cpf boolean := coalesce((select private.operator_can('credit')), false);
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_name) < 2 then return; end if;
  return query
  select c.id, c.store_id, c.full_name, case when v_read_cpf then c.cpf else '***.***.***-' || right(c.cpf, 2) end, c.phone
  from public.customers c
  where c.full_name ilike '%' || v_name || '%'
    or (length(v_digits) >= 3 and ((v_read_cpf and c.cpf like '%' || v_digits || '%')
      or regexp_replace(c.phone, '\D', '', 'g') like '%' || v_digits || '%'))
  order by c.full_name, c.id limit 30;
end;
$$;

create function public.operator_finance_customer(p_customer_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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

revoke all on function public.operator_search_customers(text), public.operator_finance_customer(uuid) from public, anon, authenticated, service_role;
grant execute on function public.operator_search_customers(text), public.operator_finance_customer(uuid) to authenticated;
notify pgrst, 'reload schema';
