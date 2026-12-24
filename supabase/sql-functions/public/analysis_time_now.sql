CREATE OR REPLACE FUNCTION public.analysis_time_now() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with waits as (
    select d.created_at, extract(epoch from (d.created_at - a.submitted_at)) / 60 as minutes
    from public.application_decisions d
    join public.applications a on a.id = d.application_id
    where d.created_at >= least(now() - interval '3 hours', ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo')
      and a.submitted_at is not null and d.created_at >= a.submitted_at
      and d.created_at - a.submitted_at < interval '24 hours'
  ),
  recent as (select count(*) as n, percentile_cont(0.5) within group (order by minutes) as median from waits where created_at >= now() - interval '3 hours'),
  today as (select count(*) as n, percentile_cont(0.5) within group (order by minutes) as median from waits
            where created_at >= ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo')
  select case
    when not ((select private.current_store_id()) is not null or (select private.is_operator())) then null
    when r.n >= 3 then jsonb_build_object('minutes', round(r.median)::integer, 'sample', r.n, 'window', 'recent')
    when t.n >= 1 then jsonb_build_object('minutes', round(t.median)::integer, 'sample', t.n, 'window', 'today')
    else jsonb_build_object('minutes', null, 'sample', 0, 'window', 'none')
  end
  from recent r, today t;
$$;
