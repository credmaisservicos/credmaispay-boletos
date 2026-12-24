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
  select i.store_id, i.view, count(*)::bigint, sum(i.amount_cents)::bigint
  from private.operator_receivable_rows(v_today, p_store_id, p_from, p_to, null) i
  group by i.store_id, i.view;
end;
$$;
