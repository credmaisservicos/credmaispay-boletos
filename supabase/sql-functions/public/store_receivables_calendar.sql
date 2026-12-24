CREATE OR REPLACE FUNCTION public.store_receivables_calendar() RETURNS TABLE(month date, late boolean, cents bigint, items bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return query
  with items as (
    select i.due_on, private.net_payout_cents(i.sale_id, s.entry_cents + r.before_cents, s.entry_cents + r.upto_cents) as cents
    from public.installments i
    join public.sales s on s.id = i.sale_id
    cross join lateral private.installment_principal_range(i.id) r
    where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
    union all
    select (s.created_at at time zone 'America/Sao_Paulo')::date, private.net_payout_cents(s.id, 0, s.entry_cents)
    from public.sales s where s.store_id = v_store and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
    union all
    select ai.due_on, (greatest(a.store_share_cents - coalesce((select sum(p.amount_cents) from public.store_payouts p
        join public.agreement_installments x on x.id = p.agreement_installment_id where x.agreement_id = a.id), 0), 0)
      / greatest((select count(*) from public.agreement_installments y where y.agreement_id = a.id and y.status = 'open'), 1))::bigint
    from public.agreements a join public.agreement_installments ai on ai.agreement_id = a.id
    where a.store_id = v_store and a.status = 'active' and ai.status = 'open'
  )
  select date_trunc('month', due_on)::date, due_on < v_today, sum(cents)::bigint, count(*)::bigint
  from items group by 1, 2 order by 1, 2;
end; $$;
