create function public.store_catalog_page(p_page integer default 1, p_filter text default 'todos',
  p_query text default '', p_category text default '', p_measure text default '', p_application text default '', p_sort text default 'nome')
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_stock boolean := (select private.store_can('estoque_ler'));
  v_tires boolean;
  v_size text;
  v_query text;
  v_since timestamptz := (((statement_timestamp() at time zone 'America/Sao_Paulo')::date - 89)::timestamp
    at time zone 'America/Sao_Paulo');
  v_result jsonb;
begin
  if v_store is null or not (select private.store_can('produtos_ler')) then
    raise exception 'catalog access required' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000
    or p_filter is null or p_filter not in ('todos','produtos','servicos','baixo','inativos')
    or p_sort is null or p_sort not in ('nome','preco-menor','preco-maior','estoque','vendidos')
    or p_query is null or length(p_query)>80 or p_category is null or length(p_category)>80
    or p_measure is null or length(p_measure)>30 or p_application is null
    or p_application not in ('','Passeio','Utilitários','Caminhões e ônibus','Motocicletas','Agrícola','Industrial') then
    raise exception 'invalid catalog filters' using errcode = '22023';
  end if;
  if not v_stock and (p_filter='baixo' or p_sort='estoque') then
    raise exception 'stock access required' using errcode = '42501';
  end if;
  select exists(select 1 from public.stores s where s.id=v_store and s.segment='pneus')
    or exists(select 1 from public.store_products p where p.store_id=v_store and p.niche='pneus')
    into v_tires;
  v_size := regexp_replace(lower(p_measure),'[^a-z0-9]','','g');
  v_query := lower(p_query collate pg_catalog."pt-BR-x-icu");

  with variant_stock as materialized (
    select v.product_id, sum(v.stock_qty)::bigint as stock, bool_or(v.price_cents is not null) as variant_prices
    from public.product_variants v
    where v.store_id=v_store and v.active
    group by v.product_id
  ), sold as materialized (
    select a.product_id, count(*) as sold_count
    from public.sales s join public.applications a on a.id=s.application_id and a.store_id=s.store_id
    where p_sort='vendidos' and s.store_id=v_store and s.created_at>=v_since
      and s.status in ('active','paid') and a.product_id is not null
    group by a.product_id
  ), catalog as materialized (
    select p.id,p.name,p.kind,p.niche,p.category,p.unit,p.price_cents,p.entry_cents,p.installment_count,
      p.payment_frequency,p.active,p.track_stock,p.min_stock,p.photo_paths,p.sku,p.brand,p.barcode,p.attributes,
      p.network_source_product_id,p.network_price_editable,
      coalesce(v.stock,p.stock_qty) as stock,(v.product_id is not null) as has_variants,
      coalesce(v.variant_prices,false) as variant_prices,coalesce(s.sold_count,0) as sold_count
    from public.store_products p
    left join variant_stock v on v.product_id=p.id
    left join sold s on s.product_id=p.id
    where p.store_id=v_store
  ), filtered as materialized (
    select p.*,
      case p_sort when 'preco-menor' then p.price_cents when 'preco-maior' then -p.price_cents
        when 'estoque' then p.stock when 'vendidos' then -p.sold_count end as sort_number,
      (case when p_sort in ('nome','vendidos') then p.name end) collate pg_catalog."pt-BR-x-icu" as sort_name
    from catalog p
    where (case p_filter when 'todos' then true when 'inativos' then not p.active else p.active end)
      and (p_filter<>'produtos' or p.kind='product')
      and (p_filter<>'servicos' or p.kind='service')
      and (p_filter<>'baixo' or (p.track_stock and p.stock<=p.min_stock))
      and (p_category='' or p.category=p_category)
      and (not v_tires or (p_measure='' and p_application='') or (p.niche='pneus'
        and (p_measure='' or (v_size<>'' and jsonb_typeof(p.attributes->'medida_pneu')='string'
          and position(v_size in regexp_replace(lower(p.attributes->>'medida_pneu'),'[^a-z0-9]','','g'))>0))
        and (p_application='' or (jsonb_typeof(p.attributes->'aplicacao')='string'
          and btrim(p.attributes->>'aplicacao')=p_application))))
      and (v_query='' or exists (
        select 1 from unnest(array[p.name,p.sku,p.brand,p.category,p.barcode]) val(value)
        where position(v_query in lower(val.value collate pg_catalog."pt-BR-x-icu"))>0
      ))
  ), amounts as (
    select count(*) as items from filtered
  ), bounds as (
    select a.items, least(p_page,greatest(1,ceil(a.items/24.0)::integer)) as page from amounts a
  ), visible as (
    select p.* from filtered p order by p.sort_number,p.sort_name,p.id
    offset (select (b.page-1)*24 from bounds b) limit 24
  ), category_counts as (
    select coalesce(nullif(p.category,''),'Sem categoria') as category,count(*) as total,min(p.id::text) as first_id
    from catalog p where p.active
    group by 1 order by total desc,first_id limit 4
  ), totals as (
    select count(*) as catalog_count,
      count(*) filter(where p.active) as active,
      count(*) filter(where p.active and p.kind='product') as products,
      count(*) filter(where p.active and p.kind='service') as services,
      count(*) filter(where v_stock and p.active and p.track_stock) as tracked,
      count(*) filter(where v_stock and p.active and p.track_stock and p.stock<=p.min_stock) as low,
      count(*) filter(where v_stock and p.active and p.track_stock and p.stock<=0) as out
    from catalog p
  )
  select jsonb_build_object(
    'page',b.page,'filtered_count',b.items,'totals',to_jsonb(t),'show_tires',v_tires,
    'categories',coalesce((select jsonb_agg(c.category order by c.category collate "C")
      from (select distinct p.category from catalog p where p.category is not null and p.category<>'') c),'[]'::jsonb),
    'by_category',coalesce((select jsonb_agg(to_jsonb(c)-'first_id' order by c.total desc,c.first_id) from category_counts c),'[]'::jsonb),
    'rows',coalesce((select jsonb_agg((to_jsonb(x)-'sort_number'-'sort_name'-'barcode')
      || case when v_stock then '{}'::jsonb else jsonb_build_object('stock',0,'min_stock',0) end order by x.sort_number,x.sort_name,x.id)
      from visible x),'[]'::jsonb)
  ) into v_result from bounds b cross join totals t;
  return v_result;
end;
$$;
revoke all on function public.store_catalog_page(integer,text,text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.store_catalog_page(integer,text,text,text,text,text,text) to authenticated;
notify pgrst,'reload schema';
