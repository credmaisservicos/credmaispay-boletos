CREATE OR REPLACE FUNCTION public.prepare_store_bulk_import(p_job_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id); v_rows integer; v_rejected integer;
begin
  if v_job.prepared_at is not null then return; end if;
  if v_job.status<>'staged' or v_job.received_rows<>v_job.total_rows then
    raise exception 'complete the import upload first' using errcode='22023';
  end if;
  select count(*) into v_rows from public.import_jobs j join public.import_rows r on r.job_id=j.id
    where j.parent_job_id=v_job.id and r.created_at>statement_timestamp()-interval '720 hours';
  if v_rows<>v_job.total_rows then raise exception 'import preview expired' using errcode='P0D05'; end if;

  if v_job.kind='customers' then
    with candidates as (
      select r.job_id,r.row_number,count(*) over(partition by regexp_replace(r.fields->>'cpf','\D','','g')) as matches
      from public.import_rows r join public.import_jobs j on j.id=r.job_id
      where j.parent_job_id=v_job.id and (r.status='staged' or r.error_codes=array['duplicate_cpf'])
    )
    update public.import_rows r set status='rejected',proposed_action=null,normalized_fields=null,error_codes=array['duplicate_cpf']
    from candidates x where x.matches>1 and r.job_id=x.job_id and r.row_number=x.row_number and r.status='staged';
  else
    with candidates as materialized (
      select r.job_id,r.row_number,
        nullif(lower(trim(r.fields->>'sku')),'') as sku,nullif(trim(r.fields->>'barcode'),'') as barcode,
        nullif(lower(trim(r.fields->>'name')),'') as name,coalesce(lower(trim(r.fields->>'brand')),'') as brand,
        (case when r.status='staged' then r.normalized_fields
          else private.plan_store_product_import(v_job.store_id,r.fields,v_job.mode) end)->>'target_id' as target
      from public.import_rows r join public.import_jobs j on j.id=r.job_id
      where j.parent_job_id=v_job.id and (r.status='staged' or r.error_codes=array['duplicate_in_batch'])
    ), matches as (
      select x.*,
        count(*) over(partition by sku) as sku_matches,count(*) over(partition by barcode) as barcode_matches,
        count(*) over(partition by target) as target_matches,count(*) over(partition by name,brand) as name_matches,
        count(*) filter(where sku is null and barcode is null) over(partition by name,brand) as name_only_matches
      from candidates x
    )
    update public.import_rows r set status='rejected',proposed_action=null,normalized_fields=null,error_codes=array['duplicate_in_batch']
    from matches x where r.job_id=x.job_id and r.row_number=x.row_number and r.status='staged' and (
      (x.sku is not null and x.sku_matches>1) or (x.barcode is not null and x.barcode_matches>1) or
      (x.target is not null and x.target_matches>1) or (x.name is not null and x.name_matches>1 and x.name_only_matches>0)
    );
  end if;
  with rejects as (
    select j.id,count(*) filter(where r.status='rejected') as amount
    from public.import_jobs j join public.import_rows r on r.job_id=j.id where j.parent_job_id=v_job.id group by j.id
  ), counted as (
    update public.import_jobs j set rejected_rows=x.amount from rejects x where j.id=x.id returning j.rejected_rows
  ) select coalesce(sum(rejected_rows),0) into v_rejected from counted;
  update public.import_jobs set prepared_at=now(),rejected_rows=v_rejected where id=v_job.id;
end;
$$;
