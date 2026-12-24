CREATE OR REPLACE FUNCTION private.plan_store_product_import(p_store uuid, p_fields jsonb, p_mode text) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $_$
declare
  v_name text:=nullif(trim(p_fields->>'name'),'');
  v_brand text:=nullif(trim(p_fields->>'brand'),'');
  v_sku text:=nullif(trim(p_fields->>'sku'),'');
  v_barcode text:=nullif(trim(p_fields->>'barcode'),'');
  v_description text:=nullif(trim(p_fields->>'description'),'');
  v_kind text:=nullif(lower(trim(p_fields->>'kind')),'');
  v_price bigint;
  v_cost bigint;
  v_sku_match uuid;
  v_barcode_matches uuid[];
  v_name_matches uuid[];
  v_target uuid;
  v_item public.store_products;
  v_old jsonb;
  v_new jsonb;
begin
  if p_fields-array['name','brand','sku','barcode','description','price_cents','cost_cents','kind']<>'{}'::jsonb then
    return '{"error":"unsupported_fields"}';
  end if;
  if exists(select 1 from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'null'
    and jsonb_typeof(f.value)<>case when f.key in ('price_cents','cost_cents') then 'number' else 'string' end)
    or (v_name is not null and length(v_name) not between 2 and 120) or length(v_brand)>80 or length(v_sku)>60
    or v_barcode !~ '^[0-9A-Za-z-]{4,40}$' or length(v_description)>2000 or v_kind not in ('product','service')
    or (p_fields->>'price_cents') !~ '^[1-9][0-9]{0,10}$' or (p_fields->>'cost_cents') !~ '^(0|[1-9][0-9]{0,10})$' then
    return '{"error":"invalid_fields"}';
  end if;
  v_price:=(p_fields->>'price_cents')::bigint;
  v_cost:=(p_fields->>'cost_cents')::bigint;
  if v_sku is null and v_barcode is null and v_name is null then
    return '{"error":"missing_identity"}';
  end if;

  if v_sku is not null then
    select p.id into v_sku_match from public.store_products p where p.store_id=p_store and lower(p.sku)=lower(v_sku);
  end if;
  if v_barcode is not null then
    select array(select p.id from public.store_products p where p.store_id=p_store and p.barcode=v_barcode limit 2) into v_barcode_matches;
  end if;
  if cardinality(v_barcode_matches)>1 or (v_sku_match is not null and v_barcode_matches[1]<>v_sku_match) then
    return '{"error":"ambiguous_identity"}';
  end if;
  v_target:=coalesce(v_sku_match,v_barcode_matches[1]);
  if v_target is null and v_name is not null then
    select array(select p.id from public.store_products p where p.store_id=p_store and lower(trim(p.name))=lower(v_name)
      and coalesce(lower(trim(p.brand)),'')=coalesce(lower(v_brand),'') limit 2) into v_name_matches;
    if cardinality(v_name_matches)>1 then return '{"error":"ambiguous_identity"}'; end if;
    v_target:=v_name_matches[1];
  end if;

  if v_target is null then
    if v_name is null or v_price is null then return '{"error":"missing_new_product_fields"}'; end if;
    return jsonb_build_object('action','create','next',jsonb_build_object('name',v_name,'brand',v_brand,'sku',v_sku,
      'barcode',v_barcode,'description',v_description,'price_cents',v_price,'cost_cents',v_cost,'kind',coalesce(v_kind,'product')));
  end if;

  select * into v_item from public.store_products where id=v_target and store_id=p_store;
  if not found or not v_item.active then return '{"error":"inactive_or_service"}'; end if;
  -- The import never turns a product into a service or back: the stock rules differ.
  if v_kind is not null and v_kind<>v_item.kind then return '{"error":"kind_mismatch"}'; end if;
  v_old:=jsonb_build_object('name',v_item.name,'brand',v_item.brand,'sku',v_item.sku,'barcode',v_item.barcode,
    'description',v_item.description,'price_cents',v_item.price_cents,'cost_cents',v_item.cost_cents);
  if p_mode='fill_missing' then
    v_name:=v_item.name;
    v_brand:=coalesce(v_item.brand,v_brand);
    v_sku:=coalesce(v_item.sku,v_sku);
    v_barcode:=coalesce(v_item.barcode,v_barcode);
    if nullif(trim(v_item.description),'') is not null or v_description is null then v_description:=v_item.description; end if;
    v_price:=v_item.price_cents;
    v_cost:=coalesce(v_item.cost_cents,v_cost);
  else
    v_name:=coalesce(v_name,v_item.name);
    v_brand:=coalesce(v_brand,v_item.brand);
    v_sku:=coalesce(v_sku,v_item.sku);
    v_barcode:=coalesce(v_barcode,v_item.barcode);
    v_description:=coalesce(v_description,v_item.description);
    v_price:=coalesce(v_price,v_item.price_cents);
    v_cost:=coalesce(v_cost,v_item.cost_cents);
  end if;
  if v_price<>v_item.price_cents and not private.can_change_network_product_price(v_item) then
    return '{"error":"network_price_locked"}';
  end if;
  if v_price<=v_item.entry_cents then return '{"error":"price_below_entry"}'; end if;
  v_new:=jsonb_build_object('name',v_name,'brand',v_brand,'sku',v_sku,'barcode',v_barcode,
    'description',v_description,'price_cents',v_price,'cost_cents',v_cost);
  return jsonb_build_object('action',case when v_new=v_old then 'skip' else 'update' end,'target_id',v_target,'before',v_old,'next',v_new);
end;
$_$;
