CREATE OR REPLACE FUNCTION public.operator_search_customers(p_search text) RETURNS TABLE(id uuid, store_id uuid, full_name text, cpf text, phone text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
