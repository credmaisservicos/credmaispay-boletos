CREATE OR REPLACE FUNCTION public.operator_receivables_summary(p_store_id uuid DEFAULT NULL::uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS TABLE(store_id uuid, view text, installment_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select i.store_id, v.view, count(*)::bigint, coalesce(sum(i.amount_cents), 0)::bigint
  from public.installments i
  cross join lateral (select
    case when i.status = 'paid' then 'pagos' when i.status = 'cancelled' then null when i.due_on < v_today then 'atrasados' else 'proximos' end as view,
    case when i.status = 'paid' then (i.paid_at at time zone 'America/Sao_Paulo')::date else i.due_on end as day) v
  where v.view is not null and (p_store_id is null or i.store_id = p_store_id)
    and (p_from is null or v.day >= p_from) and (p_to is null or v.day <= p_to)
  group by i.store_id, v.view;
end;
$$;
