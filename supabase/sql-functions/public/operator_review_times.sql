CREATE OR REPLACE FUNCTION public.operator_review_times(p_since date) RETURNS TABLE(operator_id uuid, decisions bigint, avg_minutes numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with first_decision as (
    select distinct on (d.application_id) d.application_id, d.operator_id, d.created_at
    from public.application_decisions d
    where d.created_at >= (p_since::timestamp at time zone 'America/Sao_Paulo')
    order by d.application_id, d.created_at, d.id
  ), timed as (
    select f.operator_id, extract(epoch from (f.created_at - coalesce(a.submitted_at, a.created_at))) / 60 as minutes
    from first_decision f join public.applications a on a.id = f.application_id
  )
  select t.operator_id, count(*)::bigint, round(avg(t.minutes)::numeric, 1)
  from timed t where t.minutes >= 0
  group by t.operator_id
  order by count(*) desc;
end;
$$;
