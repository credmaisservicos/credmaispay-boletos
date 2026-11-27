-- Prefer recorded opportunity links. Attribute an old standalone proposal only when its origin is unambiguous.
create or replace function public.field_forms_page(p_limit integer default 25)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit,25),1),500);
begin
  if (select private.current_field_agent()) is null then raise exception 'field agent required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',p.id,'created_at',p.created_at,'name',p.full_name,'store',st.name,'agent',a.full_name,
    'buyer_name',p.buyer_company->>'legal_name','amount_cents',p.amount_cents,'pre_status',p.status,
    'application_status',ap.status,'sale_cents',sa.sale_amount_cents,'sale_status',sa.status
  ) order by p.created_at desc,p.id desc)
  from (
    select f.* from public.pre_applications f
    where private.field_native_module_access(f.id,null,f.field_agent_id)
    order by f.created_at desc,f.id desc limit v_limit+1
  ) p
  join public.stores st on st.id=p.store_id
  join public.field_agents a on a.user_id=p.field_agent_id
  left join public.field_opportunities o on o.pre_application_id=p.id
  left join lateral (
    select candidates.id,candidates.status from (
      select x.id,x.status,x.created_at from public.field_opportunity_applications l
      join public.applications x on x.id=l.application_id and x.store_id=p.store_id
      where l.opportunity_id=o.id and x.status<>'draft' and private.field_native_module_access(null,x.id,x.field_agent_id)
      union all
      select x.id,x.status,x.created_at from public.applications x
      join public.customers c on c.id=x.customer_id and c.store_id=x.store_id
      where o.id is null and x.store_id=p.store_id and x.status<>'draft' and x.field_agent_id=p.field_agent_id and c.cpf=p.cpf
        and (x.buyer_company->>'cnpj') is not distinct from (p.buyer_company->>'cnpj')
        and p.created_at between x.created_at-interval '30 days' and x.created_at
        and not exists(select 1 from public.field_opportunity_applications l where l.application_id=x.id)
        and private.field_native_module_access(null,x.id,x.field_agent_id)
        and not exists(select 1 from public.pre_applications other
          where other.id<>p.id and other.store_id=p.store_id and other.field_agent_id=p.field_agent_id
            and other.cpf=p.cpf and other.status<>'discarded'
            and other.buyer_company->>'cnpj' is not distinct from p.buyer_company->>'cnpj'
            and other.created_at between x.created_at-interval '30 days' and x.created_at)
    ) candidates
    where p.status<>'discarded'
    order by candidates.created_at desc,candidates.id desc limit 1
  ) ap on true
  left join public.sales sa on sa.application_id=ap.id and sa.store_id=p.store_id
  ),'[]'::jsonb);
end;
$$;
notify pgrst, 'reload schema';
