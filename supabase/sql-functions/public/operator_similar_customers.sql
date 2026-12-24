CREATE OR REPLACE FUNCTION public.operator_similar_customers() RETURNS TABLE(reason text, match_key text, customers jsonb)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  return query with groups as materialized (
    select g.reason,g.digest from private.customer_similarity_ready_groups g
    where g.reason in ('telefone','nome') and g.dismissed_at is null order by g.reason,g.id limit 300
  )
  select g.reason,m.match_key,m.customers from groups g cross join lateral (
    select min(case when g.reason='telefone' then private.customer_similarity_phone(c.phone)
      else regexp_replace(lower(btrim(c.full_name)),'[[:space:]]+',' ','g')||' · '||c.birth_date::text end) as match_key,
      jsonb_agg(jsonb_build_object('id',c.id,'cpf',c.cpf,'full_name',c.full_name,'store_name',st.name) order by c.cpf,c.id) as customers
    from private.customer_similarity_signals s join public.customers c on c.id=s.customer_id
    join public.stores st on st.id=c.store_id and st.slug not like 'loja-teste-qa-%'
    where s.reason=g.reason and s.digest=g.digest and c.archived_at is null and c.full_name<>'Titular anonimizado'
  ) m order by g.reason,m.match_key;
end $$;
