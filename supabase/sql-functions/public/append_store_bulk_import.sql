CREATE OR REPLACE FUNCTION public.append_store_bulk_import(p_job_id uuid, p_offset integer, p_rows jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id);
  v_child uuid; v_size integer; v_fingerprint bytea; v_existing bytea; v_received integer;
  v_previous_bulk_child text;
begin
  if p_offset is null or p_offset<0 or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid import offset or batch' using errcode='22023';
  end if;
  v_size:=jsonb_array_length(p_rows);
  if v_size not between 1 and 500 or octet_length(p_rows::text)>262144 or p_offset>v_job.total_rows-v_size then
    raise exception 'invalid large import batch size' using errcode='22023';
  end if;
  v_fingerprint:=extensions.digest(p_rows::text,'sha256');
  select j.batch_fingerprint into v_existing from public.import_jobs j where j.parent_job_id=v_job.id and j.batch_offset=p_offset;
  if found then
    if v_existing<>v_fingerprint then raise exception 'different rows for the same import offset' using errcode='22023'; end if;
    return v_job.received_rows;
  end if;
  if p_offset<>v_job.received_rows or v_job.status<>'staged' or v_job.prepared_at is not null
    or v_job.created_at<=statement_timestamp()-interval '720 hours' then
    raise exception 'import offset or state changed' using errcode='22023';
  end if;
  -- Supabase Postgres 15 rejects custom parameters in the function's SET clause for the migration role.
  v_previous_bulk_child:=current_setting('app.import_bulk_child',true);
  perform set_config('app.import_bulk_child','1',true);
  v_child:=case v_job.kind
    when 'customers' then public.preview_store_customer_import(p_rows,true,v_job.mode,v_job.origin)
    else public.preview_store_product_import(p_rows,v_job.mode,v_job.origin) end;
  perform set_config('app.import_bulk_child',coalesce(v_previous_bulk_child,''),true);

  update public.import_jobs set parent_job_id=v_job.id,batch_offset=p_offset,batch_fingerprint=v_fingerprint where id=v_child;
  update public.import_jobs set received_rows=received_rows+v_size where id=v_job.id returning received_rows into v_received;
  return v_received;
end;
$$;
