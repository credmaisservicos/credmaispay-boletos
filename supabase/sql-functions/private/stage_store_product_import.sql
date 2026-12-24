CREATE OR REPLACE FUNCTION private.stage_store_product_import(p_store uuid, p_actor uuid, p_rows jsonb, p_mode text, p_origin text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_job uuid;
begin
  if p_mode is null or p_mode not in ('fill_missing','overwrite') or p_origin is null or p_origin not in ('json','spreadsheet','nfe','api')
    or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid product import input' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object' or octet_length(x::text)>65536) then
    raise exception 'invalid product import batch' using errcode='22023';
  end if;
  insert into public.import_jobs(store_id,kind,origin,mode,total_rows,created_by)
  values(p_store,'products',p_origin,p_mode,jsonb_array_length(p_rows),p_actor) returning id into v_job;

  with planned as materialized (
    select x.fields,x.row_number,private.plan_store_product_import(p_store,x.fields,p_mode) as plan,
      nullif(lower(trim(x.fields->>'sku')),'') as sku,nullif(trim(x.fields->>'barcode'),'') as barcode,
      nullif(lower(trim(x.fields->>'name')),'') as name,coalesce(nullif(lower(trim(x.fields->>'brand')),''),'') as brand
    from jsonb_array_elements(p_rows) with ordinality x(fields,row_number)
  ), checked as (
    select p.*,coalesce(p.plan->>'error',case when exists(
      select 1 from planned peer where peer.row_number<>p.row_number and not (peer.plan ? 'error') and (
        peer.plan->>'target_id'=p.plan->>'target_id' or peer.sku=p.sku or peer.barcode=p.barcode
        or (peer.name=p.name and peer.brand=p.brand and ((p.sku is null and p.barcode is null) or (peer.sku is null and peer.barcode is null)))
      )
    ) then 'duplicate_in_batch' end) as issue from planned p
  )
  insert into public.import_rows(job_id,store_id,row_number,fields,normalized_fields,proposed_action,status,error_codes)
  select v_job,p_store,row_number,fields,case when issue is null then plan end,case when issue is null then plan->>'action' end,
    case when issue is null then 'staged' else 'rejected' end,case when issue is null then '{}' else array[issue] end from checked;
  update public.import_jobs set rejected_rows=(select count(*) from public.import_rows where job_id=v_job and status='rejected') where id=v_job;
  return v_job;
end;
$$;
