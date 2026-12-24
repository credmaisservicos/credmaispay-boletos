CREATE OR REPLACE FUNCTION public.store_money_summary(p_store_id uuid) RETURNS TABLE(sale_count bigint, sold_cents bigint, open_count bigint, open_cents bigint, overdue_cents bigint, paid_out_cents bigint, to_pay_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_read_payouts boolean := (select private.is_operator()) or (select private.store_can('repasses_ler'));
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_scope is null then raise exception 'store required' using errcode = '22023'; end if;
  return query select
    s.sale_count, s.sold_cents, i.open_count, i.open_cents, i.overdue_cents,
    case when v_read_payouts then p.paid_out_cents end, case when v_read_payouts then p.to_pay_cents end
  from (select count(*)::bigint as sale_count, coalesce(sum(x.sale_amount_cents), 0)::bigint as sold_cents
          from public.sales x where x.store_id = v_scope and x.status <> 'cancelled') s,
       (select count(*)::bigint as open_count, coalesce(sum(x.amount_cents), 0)::bigint as open_cents,
               coalesce(sum(x.amount_cents) filter (where x.due_on < v_today), 0)::bigint as overdue_cents
          from public.installments x where x.store_id = v_scope and x.status not in ('paid', 'cancelled')) i,
       (select coalesce(sum(x.amount_cents) filter (where x.status = 'completed'), 0)::bigint as paid_out_cents,
               coalesce(sum(x.amount_cents) filter (where x.status not in ('completed', 'cancelled')), 0)::bigint as to_pay_cents
          from public.store_payouts x where v_read_payouts and x.store_id = v_scope) p;
end;
$$;
