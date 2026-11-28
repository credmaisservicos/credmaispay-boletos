create function public.store_retail_catalog(p_query text default '', p_page integer default 1, p_product_id uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_query text;
  v_code text;
  v_result jsonb;
begin
  if v_store is null or not (select private.store_can('produtos_ler'))
    or not ((select private.store_can('vendas_concluir')) or (select private.store_can('caixa_lancar')))
    or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'retail catalog access required' using errcode = '42501';
  end if;
  if p_query is null or length(p_query)>120 or p_page is null or p_page not between 1 and 100000 then
    raise exception 'invalid retail catalog filters' using errcode = '22023';
  end if;

  if p_product_id is not null then
    select jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'barcode',p.barcode,'price_cents',p.price_cents,
      'track_stock',p.track_stock,'stock_qty',p.stock_qty,'variants',coalesce((
        select jsonb_agg(jsonb_build_object('id',v.id,'sku',v.sku,'attributes',v.attributes,
          'price_cents',v.price_cents,'stock_qty',v.stock_qty) order by v.id)
        from public.product_variants v where v.store_id=v_store and v.product_id=p.id and v.active
      ),'[]'::jsonb))
    into v_result from public.store_products p where p.id=p_product_id and p.store_id=v_store and p.active;
    return v_result;
  end if;

  v_query := regexp_replace(lower(normalize(btrim(p_query),NFKD) collate pg_catalog."pt-BR-x-icu"),U&'[\0300-\036F]','','g');
  v_code := lower(regexp_replace(p_query collate "C",'[^A-Za-z0-9]','','g'));

  with products as materialized (
    select p.id,p.name,p.sku,p.barcode,p.price_cents,p.track_stock,p.stock_qty,
      lower(regexp_replace(coalesce(p.sku,'') collate "C",'[^A-Za-z0-9]','','g')) as sku_key,
      lower(regexp_replace(coalesce(p.barcode,'') collate "C",'[^A-Za-z0-9]','','g')) as barcode_key
    from public.store_products p where p.store_id=v_store and p.active
  ), product_matches as materialized (
    select p.id,null::uuid as variant_id,
      case when v_code<>'' and v_code in (p.sku_key,p.barcode_key) then 1 else 2 end as priority
    from products p
    where v_query='' or position(v_query in regexp_replace(
        lower(normalize(p.name,NFKD) collate pg_catalog."pt-BR-x-icu"),U&'[\0300-\036F]','','g'))>0
      or (v_code<>'' and v_code in (p.sku_key,p.barcode_key))
      or (length(v_code)>=2 and (position(v_code in p.sku_key)>0 or position(v_code in p.barcode_key)>0))
  ), variants as materialized (
    select v.id,v.product_id,v.sku,v.attributes,v.price_cents,v.stock_qty,
      lower(regexp_replace(coalesce(v.sku,'') collate "C",'[^A-Za-z0-9]','','g')) as sku_key
    from public.product_variants v join products p on p.id=v.product_id
    where v.store_id=v_store and v.active and v_query<>''
  ), matches as materialized (
    select pm.id,pm.variant_id,pm.priority from product_matches pm
    union all
    select v.product_id,v.id,case when v_code<>'' and v.sku_key=v_code then 0 else 2 end
    from variants v
    where (v_code<>'' and v.sku_key=v_code)
      or (not exists (select 1 from product_matches pm where pm.id=v.product_id)
        and ((length(v_code)>=2 and position(v_code in v.sku_key)>0)
          or exists(select 1 from jsonb_each_text(v.attributes) a
            where position(v_query in regexp_replace(lower(normalize(a.key || ' ' || a.value,NFKD)
              collate pg_catalog."pt-BR-x-icu"),U&'[\0300-\036F]','','g'))>0)))
  ), page_rows as materialized (
    select m.*,p.name,p.sku,p.barcode,p.price_cents,p.track_stock,p.stock_qty,
      case when v.id is not null then jsonb_build_object('id',v.id,'sku',v.sku,'attributes',v.attributes,
        'price_cents',v.price_cents,'stock_qty',v.stock_qty) end as variant
    from matches m join products p on p.id=m.id left join variants v on v.id=m.variant_id
    where m.priority=(select min(priority) from matches)
    order by p.name collate pg_catalog."pt-BR-x-icu",m.id,m.variant_id
    offset ((p_page-1)*12) limit 13
  )
  select jsonb_build_object('hasMore',(select count(*)>12 from page_rows),
    'matches',coalesce(jsonb_agg((to_jsonb(r)-'priority'-'variant_id')
      || jsonb_build_object('exact',r.priority<2) order by r.name collate pg_catalog."pt-BR-x-icu",r.id,r.variant_id),'[]'::jsonb))
  into v_result from (select * from page_rows order by name collate pg_catalog."pt-BR-x-icu",id,variant_id limit 12) r;
  return v_result;
end;
$$;

revoke all on function public.store_retail_catalog(text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.store_retail_catalog(text,integer,uuid) to authenticated;
notify pgrst,'reload schema';
