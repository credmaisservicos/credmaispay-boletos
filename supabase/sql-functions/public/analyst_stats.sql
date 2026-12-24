CREATE OR REPLACE FUNCTION public.analyst_stats() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_uid uuid := (select auth.uid()); v_today timestamptz := ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', (select count(*) from public.application_decisions where operator_id = v_uid and created_at >= v_today),
    'week', (select count(*) from public.application_decisions where operator_id = v_uid and created_at >= now() - interval '7 days'),
    'avg_minutes_week', (select round(avg(extract(epoch from (d.created_at - a.submitted_at)) / 60)) from public.application_decisions d join public.applications a on a.id = d.application_id
      where d.operator_id = v_uid and d.created_at >= now() - interval '7 days' and d.created_at >= a.submitted_at),
    'refusal_reasons', coalesce((select jsonb_agg(x) from (select jsonb_build_object('reason', left(trim(reason), 80), 'count', count(*)) as x
      from public.application_decisions where action = 'rejected' and created_at >= now() - interval '90 days' and reason is not null
      group by left(trim(reason), 80) order by count(*) desc limit 8) q), '[]'::jsonb)
  );
end; $$;
