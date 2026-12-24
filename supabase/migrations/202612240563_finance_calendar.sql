-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: public.operator_receivable_calendar
CREATE OR REPLACE FUNCTION public.operator_receivable_calendar(p_from date, p_to date)
RETURNS TABLE(due_on date, installment_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY INVOKER
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to - p_from >= 30 then
    raise exception 'invalid calendar window' using errcode='22023';
  end if;
  return query
    select r.period_day, count(*)::bigint, sum(r.amount_cents)::bigint
    from private.operator_receivable_rows(v_today, null, p_from, p_to, null) r
    where r.view = 'proximos'
    group by r.period_day order by r.period_day;
end;
$$;
-- end function: public.operator_receivable_calendar

revoke all on function public.operator_receivable_calendar(date, date) from public, anon, authenticated, service_role;
grant execute on function public.operator_receivable_calendar(date, date) to authenticated;
