CREATE OR REPLACE FUNCTION public.preview_store_nfe_import(p_rows jsonb, p_margin_bps integer, p_stock boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_job uuid; v_plans jsonb; v_catalog jsonb; v_row record; v_issue text; v_meta jsonb;
begin
  if v_store is null or (select auth.uid()) is null or not (select private.store_can('produtos_importar')) or coalesce(public.store_billing_block(v_store),true)
    or (p_stock and not (select private.store_can('estoque_movimentar'))) then raise exception 'NF-e import access required' using errcode='42501'; end if;
  if p_margin_bps is null or p_margin_bps not between 0 and 9999 or p_stock is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid NF-e import batch' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) f where jsonb_typeof(f)<>'object') then raise exception 'invalid NF-e items' using errcode='22023'; end if;
  with items as materialized (
    select x.pos,private.nfe_catalog_item(x.fields,p_margin_bps,p_stock) as data
    from jsonb_array_elements(p_rows) with ordinality x(fields,pos)
  )
  select jsonb_agg(data order by pos),jsonb_agg(coalesce(data->'catalog','{}') order by pos) into v_plans,v_catalog from items;
  v_job:=private.preview_store_product_import(v_catalog,'fill_missing','nfe');

  for v_row in select r.row_number,r.normalized_fields,r.error_codes,x.item
    from jsonb_array_elements(v_plans) with ordinality x(item,pos)
    join public.import_rows r on r.job_id=v_job and r.store_id=v_store and r.row_number=x.pos order by r.row_number
  loop
    v_meta:=v_row.item->'meta';
    v_issue:=coalesce(v_row.item->>'error',v_row.error_codes[1]);
    if v_meta is not null then
      if (select count(*) from jsonb_array_elements(v_plans) x where x#>>'{meta,key_hash}'=v_meta->>'key_hash'
          and x#>>'{meta,item}'=v_meta->>'item')>1 then v_issue:='nfe_duplicate_item'; end if;
      if v_issue is null then v_issue:=private.check_nfe_catalog_assignment(v_store,(v_row.normalized_fields->>'target_id')::uuid,v_meta); end if;
      v_meta:=v_meta||jsonb_build_object('stock_pending',p_stock and not exists(select 1 from private.nfe_catalog_receipts r
        where r.store_id=v_store and r.key_hash=v_meta->>'key_hash' and r.item=(v_meta->>'item')::integer and r.received_at is not null));
    end if;
    update public.import_rows r set nfe_data=v_meta, status=case when v_issue is null then 'staged' else 'rejected' end,
      proposed_action=case when v_issue is null then r.proposed_action end, normalized_fields=case when v_issue is null then r.normalized_fields end,
      error_codes=case when v_issue is null then '{}'::text[] else array[v_issue] end
    where r.job_id=v_job and r.store_id=v_store and r.row_number=v_row.row_number;
  end loop;
  update public.import_jobs set rejected_rows=(select count(*) from public.import_rows where job_id=v_job and status='rejected'),
    nfe_margin_bps=p_margin_bps where id=v_job;
  return v_job;
end;
$$;
