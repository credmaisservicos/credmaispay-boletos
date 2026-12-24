CREATE OR REPLACE FUNCTION public.read_store_bulk_import(p_job_id uuid, p_after integer DEFAULT 0) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id,false); v_rows jsonb; v_next integer;
begin
  if p_after is null or p_after<0 or p_after>=v_job.total_rows then raise exception 'invalid import page' using errcode='22023'; end if;
  with entries as (
    select j.batch_offset+r.row_number as row_number,
      coalesce(r.source_line,case when (r.fields->>'line') ~ '^[1-9][0-9]{0,6}$' then (r.fields->>'line')::integer
        when v_job.origin='json' then j.batch_offset+r.row_number end) as source_line,
      r.fields,r.normalized_fields,r.proposed_action,r.error_codes
    from public.import_jobs j join public.import_rows r on r.job_id=j.id
    where j.parent_job_id=v_job.id and v_job.prepared_at is not null
      and j.batch_offset+j.total_rows>p_after and j.batch_offset+r.row_number>p_after
      and r.created_at>statement_timestamp()-interval '720 hours'
    order by j.batch_offset+r.row_number limit 26
  ), numbered as (
    select e.*,row_number() over(order by e.row_number) as pos from entries e
  )
  select coalesce(jsonb_agg(to_jsonb(n)-'pos' order by n.row_number) filter(where n.pos<=25),'[]'::jsonb),
    case when count(*)>25 then max(n.row_number) filter(where n.pos<=25) end into v_rows,v_next from numbered n;
  return to_jsonb(v_job)-array['store_id','created_by','legal_basis_code','legal_basis_confirmed_at','parent_job_id',
    'batch_offset','batch_fingerprint','confirmation_aal','nfe_margin_bps','nfe_stock_entries','nfe_classified_rows']
    || jsonb_build_object('rows',v_rows,'next_after',v_next);
end;
$_$;
