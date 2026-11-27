create function private.store_api_read_unit(p_key_id uuid,p_scope text)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare v_store uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select k.store_id into v_store from private.api_keys k join public.stores s on s.id=k.store_id and s.active
    join private.store_api_runtime r on r.singleton and r.environment=k.environment
    where k.id=p_key_id and k.revoked_at is null and k.plan_code is not null and p_scope=any(k.scopes);
  if v_store is null or coalesce(private.store_is_blocked(v_store),true) then raise exception 'unit scope required' using errcode='42501'; end if;
  return v_store;
end;
$$;

create or replace function public.read_store_api_product(p_key_id uuid,p_sku text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_api_read_unit(p_key_id,'produtos:ler');
begin
  if p_sku is null or length(btrim(p_sku)) not between 1 and 60 or p_sku~'[[:cntrl:]]' then
    raise exception 'invalid SKU' using errcode='22023';
  end if;
  return (select jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
    'price_cents',p.price_cents,'active',p.active) from public.store_products p
    where p.store_id=v_store and lower(p.sku)=lower(btrim(p_sku)));
end;
$$;

create function public.lookup_store_api_resource(p_key_id uuid,p_resource text,p_lookup text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid;
begin
  if p_resource='clientes' then
    v_store:=private.store_api_read_unit(p_key_id,'clientes:ler');
    if p_lookup is null or p_lookup !~ '^[0-9]{11}$' or not private.valid_cpf(p_lookup) then raise exception 'invalid CPF' using errcode='22023'; end if;
    return (select jsonb_build_object('id',c.id,'full_name',c.full_name,'phone',c.phone,
      'email',private.usable_customer_email(c.email),'updated_at',c.updated_at)
      from public.customers c where c.store_id=v_store and c.cpf=p_lookup and c.archived_at is null);
  elsif p_resource='solicitacoes' then
    v_store:=private.store_api_read_unit(p_key_id,'solicitacoes:ler');
    if p_lookup is null or p_lookup !~ '^[A-Za-z0-9-]{1,64}$' then raise exception 'invalid protocol' using errcode='22023'; end if;
    return (select jsonb_build_object('protocol',a.protocol,'status',a.status,'submitted_at',a.submitted_at,'updated_at',a.updated_at)
      from public.applications a where a.store_id=v_store and a.protocol=upper(p_lookup) and a.submitted_at is not null
      and a.archived_at is null and a.discarded_at is null);
  end if;
  raise exception 'invalid API resource' using errcode='22023';
end;
$$;

create function public.list_store_api_resources(p_key_id uuid,p_resource text,p_since timestamptz,p_limit integer,
  p_before_at timestamptz,p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid; v_scope text; v_result jsonb;
begin
  v_scope:=case p_resource when 'vendas' then 'vendas:ler' when 'antecipacoes' then 'antecipacoes:ler' end;
  if v_scope is null or p_since is null or not isfinite(p_since) or p_limit is null or p_limit not between 1 and 100
    or (p_before_at is null)<>(p_before_id is null) or (p_before_at is not null and (not isfinite(p_before_at) or p_before_at<p_since)) then
    raise exception 'invalid page' using errcode='22023';
  end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  with items as materialized (
    (select s.created_at,s.id,jsonb_build_object('id',s.id,'status',s.status,'created_at',s.created_at,
      'sale_amount_cents',s.sale_amount_cents,'protocol',a.protocol) as item
      from public.sales s join public.applications a on a.store_id=s.store_id and a.id=s.application_id
      where p_resource='vendas' and s.store_id=v_store and s.created_at>=p_since
      and (p_before_at is null or (s.created_at,s.id)<(p_before_at,p_before_id))
      order by s.created_at desc,s.id desc limit (p_limit+1))
    union all
    (select p.created_at,p.id,jsonb_build_object('id',p.id,'sale_id',p.sale_id,'status',p.status,'created_at',p.created_at,
      'completed_at',p.completed_at,'amount_cents',p.amount_cents,'gross_cents',p.gross_cents,'commission_cents',p.commission_cents)
      from public.store_payouts p where p_resource='antecipacoes' and p.store_id=v_store and p.source='advance' and p.created_at>=p_since
      and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
      order by p.created_at desc,p.id desc limit (p_limit+1))
  ), page as materialized (
    select * from items order by created_at desc,id desc limit p_limit
  )
  select jsonb_build_object('data',coalesce((select jsonb_agg(item order by created_at desc,id desc) from page),'[]'::jsonb),
    'next_position',case when (select count(*) from items)>p_limit then
      (select jsonb_build_object('id',id,'created_at',created_at) from page order by created_at,id limit 1) end)
    into v_result;
  return v_result;
end;
$$;

revoke all on function private.store_api_read_unit(uuid,text),public.lookup_store_api_resource(uuid,text,text),
  public.list_store_api_resources(uuid,text,timestamptz,integer,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.lookup_store_api_resource(uuid,text,text),public.list_store_api_resources(uuid,text,timestamptz,integer,timestamptz,uuid) to service_role;
notify pgrst,'reload schema';
