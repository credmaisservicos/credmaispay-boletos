CREATE OR REPLACE FUNCTION private.applications_set_field_agent() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.field_agent_id is null then
    select p.field_agent_id into new.field_agent_id
    from public.pre_applications p
    join public.customers c on c.id = new.customer_id
    where p.store_id = new.store_id and p.cpf = c.cpf and p.field_agent_id is not null
      and (p.buyer_company->>'cnpj') is not distinct from (new.buyer_company->>'cnpj')
      and p.status <> 'discarded' and p.created_at > now() - interval '30 days'
    order by p.created_at desc, p.id desc limit 1;
  end if;
  return new;
end;
$$;
