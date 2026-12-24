CREATE OR REPLACE FUNCTION private.consume_store_api_bucket(p_kind text, p_subject text, p_bucket timestamp with time zone, p_limit integer) RETURNS boolean
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  with consumed as (
    insert into private.api_request_buckets as b(kind,subject,bucket_started) values(p_kind,p_subject,p_bucket)
    on conflict(kind,subject,bucket_started) do update set hits=b.hits+1 where b.hits<p_limit returning 1
  ) select exists(select 1 from consumed);
$$;
