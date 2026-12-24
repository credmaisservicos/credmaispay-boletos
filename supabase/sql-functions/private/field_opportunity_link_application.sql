CREATE OR REPLACE FUNCTION private.field_opportunity_link_application() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_pre uuid;
begin
  if new.field_agent_id is null then return new; end if;
  select p.id into v_pre
  from public.pre_applications p
  join public.customers c on c.id = new.customer_id
  where p.store_id = new.store_id and p.cpf = c.cpf and p.field_agent_id = new.field_agent_id
    and (p.buyer_company->>'cnpj') is not distinct from (new.buyer_company->>'cnpj')
    and p.status <> 'discarded' and p.created_at > now() - interval '30 days'
  order by p.created_at desc, p.id desc limit 1;
  insert into public.field_opportunity_applications(application_id, opportunity_id)
    select new.id, o.id from public.field_opportunities o where o.pre_application_id = v_pre;
  update public.field_opportunities set application_id = new.id, updated_at = now()
    where pre_application_id = v_pre and application_id is null;
  return new;
end;
$$;
