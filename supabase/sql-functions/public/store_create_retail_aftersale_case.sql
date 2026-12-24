CREATE OR REPLACE FUNCTION public.store_create_retail_aftersale_case(p_sale_id uuid, p_sale_item_id uuid, p_request_key uuid, p_kind text, p_summary text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('pos_venda_editar'); v_case_id uuid; v_summary text:=trim(coalesce(p_summary,''));
  v_fingerprint text; v_existing_fingerprint text;
begin
  if p_request_key is null or p_kind is null or p_kind not in ('warranty','exchange','return','repair') or length(v_summary) not between 3 and 1000 then
    raise exception 'invalid aftersale case' using errcode='22023';
  end if;
  v_fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('sale_id',p_sale_id,'sale_item_id',p_sale_item_id,
    'kind',p_kind,'summary',v_summary)::text,'UTF8'),'sha256'),'hex');
  select id,request_fingerprint into v_case_id,v_existing_fingerprint from public.store_retail_aftersale_cases where store_id=v_store and request_key=p_request_key;
  if v_case_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale request payload changed' using errcode='P2001'; end if;
    return v_case_id;
  end if;
  if not exists(select 1 from public.store_retail_sales where id=p_sale_id and store_id=v_store)
    or not exists(select 1 from public.store_retail_sale_items where id=p_sale_item_id and sale_id=p_sale_id and store_id=v_store) then
    raise exception 'sale item unavailable' using errcode='42501';
  end if;
  insert into public.store_retail_aftersale_cases(store_id,sale_id,sale_item_id,request_key,request_fingerprint,kind,summary,created_by)
    values(v_store,p_sale_id,p_sale_item_id,p_request_key,v_fingerprint,p_kind,v_summary,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_case_id;
  if v_case_id is null then
    select id,request_fingerprint into v_case_id,v_existing_fingerprint from public.store_retail_aftersale_cases where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'aftersale retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale request payload changed' using errcode='P2001'; end if;
    return v_case_id;
  end if;
  insert into public.store_retail_aftersale_events(store_id,case_id,request_key,request_fingerprint,event_type,status,notes,created_by)
    values(v_store,v_case_id,p_request_key,v_fingerprint,'opened','open',v_summary,(select auth.uid()));
  return v_case_id;
end; $$;
