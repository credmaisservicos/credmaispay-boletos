CREATE OR REPLACE FUNCTION public.store_create_retail_sale(p_request_key uuid, p_payment_method text, p_customer_name text, p_customer_phone text, p_items jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid:=(select private.current_store_id());
  v_sale_id uuid;
  v_item jsonb;
  v_product public.store_products%rowtype;
  v_variant public.product_variants%rowtype;
  v_product_id uuid;
  v_variant_id uuid;
  v_quantity integer;
  v_price bigint;
  v_total bigint:=0;
  v_name text:=nullif(trim(coalesce(p_customer_name,'')),'');
  v_phone text:=nullif(regexp_replace(coalesce(p_customer_phone,''),'[^0-9]','','g'),'');
  v_fingerprint text;
  v_existing_fingerprint text;
  v_stock integer;
begin
  if v_store is null or not ((select private.store_can('vendas_concluir')) or (select private.store_can('caixa_lancar'))) then raise exception 'access denied' using errcode = '42501'; end if;
  if coalesce(public.store_billing_block(v_store),true) then
    raise exception 'store selling access required' using errcode='42501';
  end if;
  if p_request_key is null or p_payment_method is null or p_payment_method not in ('cash','pix','debit_card','credit_card') then
    raise exception 'invalid retail sale' using errcode='22023';
  end if;
  if v_name is not null and length(v_name) not between 2 and 120 then raise exception 'invalid customer name' using errcode='22023'; end if;
  if v_phone is not null and v_phone !~ '^[0-9]{8,20}$' then raise exception 'invalid customer phone' using errcode='22023'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' then
    raise exception 'invalid retail sale items' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid retail sale items' using errcode='22023';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_items) as item(value)
    where jsonb_typeof(item.value)<>'object'
      or coalesce(item.value->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or (item.value->>'variant_id' is not null and item.value->>'variant_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      or coalesce(item.value->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
      or case when coalesce(item.value->>'quantity','') ~ '^[1-9][0-9]{0,5}$' then (item.value->>'quantity')::integer>100000 else false end
  ) then raise exception 'invalid retail sale items' using errcode='22023'; end if;
  if exists(
    select 1 from (
      select (item.value->>'product_id')::uuid product_id,nullif(item.value->>'variant_id','')::uuid variant_id
      from jsonb_array_elements(p_items) as item(value) group by 1,2 having count(*)>1
    ) duplicate_items
  ) then raise exception 'duplicate retail sale item' using errcode='22023'; end if;

  select encode(extensions.digest(convert_to(jsonb_build_object(
    'payment_method',p_payment_method,'customer_name',v_name,'customer_phone',v_phone,
    'items',(select jsonb_agg(jsonb_build_object('product_id',(item.value->>'product_id')::uuid,
      'variant_id',nullif(item.value->>'variant_id','')::uuid,'quantity',(item.value->>'quantity')::integer)
      order by (item.value->>'product_id')::uuid,nullif(item.value->>'variant_id','')::uuid nulls first)
      from jsonb_array_elements(p_items) as item(value))
  )::text,'UTF8'),'sha256'),'hex') into v_fingerprint;

  -- The unique request key is claimed before touching inventory; retries return without a second decrement.
  insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,customer_name,customer_phone,total_cents,sold_by)
    values(v_store,p_request_key,v_fingerprint,p_payment_method,v_name,v_phone,0,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_sale_id;
  if v_sale_id is null then
    select id,request_fingerprint into v_sale_id,v_existing_fingerprint from public.store_retail_sales where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'retail sale retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'retail sale request payload changed' using errcode='P2001'; end if;
    return v_sale_id;
  end if;

  for v_item in select item.value from jsonb_array_elements(p_items) as item(value)
    order by (item.value->>'product_id')::uuid,(item.value->>'variant_id')::uuid nulls first loop
    v_variant:=null;
    v_product_id:=(v_item->>'product_id')::uuid;
    v_variant_id:=nullif(v_item->>'variant_id','')::uuid;
    v_quantity:=(v_item->>'quantity')::integer;
    select * into v_product from public.store_products p
      where p.id=v_product_id and p.store_id=v_store and p.active for update;
    if not found then raise exception 'product unavailable' using errcode='P0002'; end if;
    if v_variant_id is null then
      if exists(select 1 from public.product_variants pv where pv.product_id=v_product_id and pv.store_id=v_store and pv.active) then
        raise exception 'select an active product variant' using errcode='22023';
      end if;
      v_price:=v_product.price_cents;
    else
      select * into v_variant from public.product_variants pv
        where pv.id=v_variant_id and pv.product_id=v_product_id and pv.store_id=v_store and pv.active for update;
      if not found then raise exception 'variant unavailable' using errcode='P0002'; end if;
      v_price:=coalesce(v_variant.price_cents,v_product.price_cents);
    end if;
    if v_product.track_stock then
      if v_variant_id is null then
        update public.store_products set stock_qty=stock_qty-v_quantity,updated_at=now()
          where id=v_product_id and store_id=v_store and stock_qty>=v_quantity returning stock_qty into v_stock;
      else
        update public.product_variants set stock_qty=stock_qty-v_quantity
          where id=v_variant_id and product_id=v_product_id and store_id=v_store and active and stock_qty>=v_quantity returning stock_qty into v_stock;
      end if;
      if not found then raise exception 'insufficient stock' using errcode='23514'; end if;
      insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,retail_sale_id,created_by)
        values(v_store,v_product_id,v_variant_id,-v_quantity,'venda_direta','Venda paga pela loja',v_sale_id,(select auth.uid()));
    end if;
    insert into public.store_retail_sale_items(store_id,sale_id,product_id,variant_id,product_name,variant_attributes,quantity,unit_price_cents,total_cents)
      values(v_store,v_sale_id,v_product_id,v_variant_id,v_product.name,coalesce(v_variant.attributes,'{}'::jsonb),v_quantity,v_price,v_price*v_quantity);
    v_total:=v_total+v_price*v_quantity;
  end loop;
  update public.store_retail_sales set total_cents=v_total where id=v_sale_id and store_id=v_store;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'retail_sale.created',jsonb_build_object('sale_id',v_sale_id,'total_cents',v_total,'payment_method',p_payment_method));
  return v_sale_id;
end; $_$;
