CREATE OR REPLACE FUNCTION public.operator_customer_similarity_comparison(p_group_id uuid, p_page integer DEFAULT 1, p_application_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_group record; v_customer uuid; v_page integer; v_items jsonb;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  select * into v_group from private.customer_similarity_ready_groups where id=p_group_id;
  if not found then return null; end if;
  select a.customer_id into v_customer from public.applications a where a.id=p_application_id and a.buyer_company is null;
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_group.people/12.0)::integer)));
  with representatives as (
    select distinct on(c.cpf) c.id,c.cpf,c.full_name,st.name as store_name,(c.id is not distinct from v_customer) as subject
    from private.customer_similarity_signals s join public.customers c on c.id=s.customer_id
    join public.stores st on st.id=c.store_id and st.slug not like 'loja-teste-qa-%'
    where s.reason=v_group.reason and s.digest=v_group.digest and c.archived_at is null and c.full_name<>'Titular anonimizado'
    order by c.cpf,(c.id is not distinct from v_customer) desc,c.created_at desc,c.id
  )
  select coalesce(jsonb_agg(to_jsonb(m) order by m.subject desc,m.cpf),'[]'::jsonb) into v_items from (
    select * from representatives order by subject desc,cpf offset (v_page-1)::bigint*12 limit 12
  ) m;
  return jsonb_build_object('id',v_group.id,'revision',v_group.revision,'reason',v_group.reason,'count',v_group.people,'page',v_page,
    'dismissed_at',v_group.dismissed_at,'items',v_items);
end $$;
