CREATE OR REPLACE FUNCTION public.operator_cash_forecast() RETURNS TABLE(month date, installments_cents bigint, agreements_cents bigint, overdue_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with months as (select generate_series(date_trunc('month', v_today)::date, (date_trunc('month', v_today) + interval '11 months')::date, interval '1 month')::date as month)
  select m.month,
    (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on >= v_today and date_trunc('month', i.due_on)::date = m.month)::bigint,
    (select coalesce(sum(ai.amount_cents), 0) from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id where a.status = 'active' and ai.status = 'open' and ai.due_on >= v_today and date_trunc('month', ai.due_on)::date = m.month)::bigint,
    case when m.month = date_trunc('month', v_today)::date then (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today)::bigint else 0::bigint end
  from months m order by m.month;
end; $$;
