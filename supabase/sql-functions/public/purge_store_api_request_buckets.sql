CREATE OR REPLACE FUNCTION public.purge_store_api_request_buckets() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_removed integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  with expired as (
    select b.kind,b.subject,b.bucket_started from private.api_request_buckets b
    where (b.kind in ('key','origin') and b.bucket_started<now()-interval '48 hours')
      or (b.kind='unit' and b.bucket_started<now()-interval '62 days')
    order by b.bucket_started limit 5000 for update skip locked
  )
  delete from private.api_request_buckets b using expired e
    where (b.kind,b.subject,b.bucket_started)=(e.kind,e.subject,e.bucket_started);
  get diagnostics v_removed=row_count;

  with stale as (
    select store_id,key_id,operation,request_hash from private.store_api_idempotency
    where expires_at<=now() order by expires_at limit 5000 for update skip locked
  )
  delete from private.store_api_idempotency i using stale e
    where (i.store_id,i.key_id,i.operation,i.request_hash)=(e.store_id,e.key_id,e.operation,e.request_hash);
  return v_removed;
end;
$$;
