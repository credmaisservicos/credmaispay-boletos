CREATE OR REPLACE FUNCTION public.store_fill_time(p_store_id uuid) RETURNS TABLE(avg_minutes integer, form_count bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select round(avg(x.minutes))::integer, count(*)::bigint
  from (select extract(epoch from (a.submitted_at - a.created_at)) / 60 as minutes
        from public.applications a
        where a.store_id = p_store_id and a.submitted_at is not null
          and a.created_at >= ((now() at time zone 'America/Sao_Paulo')::date - 90)::timestamp at time zone 'America/Sao_Paulo') x
  where x.minutes between 0 and 1440;
$$;
