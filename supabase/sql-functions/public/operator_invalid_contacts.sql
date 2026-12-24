CREATE OR REPLACE FUNCTION public.operator_invalid_contacts() RETURNS TABLE(customer_id uuid, cpf text, full_name text, phone text, email text, store_name text, problems text[])
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  return query
    select c.id,c.cpf,c.full_name,c.phone,c.email,s.name,p.problems
    from public.customers c join public.stores s on s.id=c.store_id
    cross join lateral (select regexp_replace(c.phone,'\D','','g') as digits) f
    cross join lateral (select array_remove(array[
      case when length(f.digits) not between 10 and 11 then 'telefone' end,
      case when length(f.digits)=11 and substr(f.digits,3,1)<>'9' then 'celular' end,
      case when private.usable_customer_email(c.email) is null then 'email' end],null) as problems) p
    where s.slug not like 'loja-teste-qa-%' and cardinality(p.problems)>0
    order by c.full_name,c.id limit 500;
end;
$$;
