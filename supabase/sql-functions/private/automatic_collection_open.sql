CREATE OR REPLACE FUNCTION private.automatic_collection_open(p_at timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE STRICT
    SET search_path TO ''
    AS $$
  select local_time.value::time >= time '08:00' and local_time.value::time < time '20:00'
    and extract(isodow from local_time.value) <> 7
    and not exists (select 1 from public.holidays h where h.day = local_time.value::date)
  from (select p_at at time zone 'America/Sao_Paulo' as value) local_time;
$$;
