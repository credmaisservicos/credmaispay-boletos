-- Store daily cash close ("Caixa do dia"): what happened on one Brazil calendar day, summed in the database
-- (the API caps lists at 1000 rows). Read-only. Same scope rule as store_money_summary; store users also need
-- the "financeiro" capability (same rule as private.store_can, checked again by the page).
-- Paid method: 'bank' = confirmed by CredMaisPay Bank (Pix/boleto), 'manual' = written off by hand,
-- null = history from before paid_method existed (reported as "other").

create function public.store_daily_cash(p_store_id uuid, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_from timestamptz := p_day::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := (p_day + 1)::timestamp at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  if v_scope is null or p_day is null then raise exception 'store and day required' using errcode = '22023'; end if;
  if not (select private.is_operator()) and not (select private.store_can('financeiro')) then
    raise exception 'access denied' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'day', p_day,
    -- Sales made that day and still valid (same rule as sales_since_summary on the home page).
    'sales', (select jsonb_build_object('count', count(*), 'amount_cents', coalesce(sum(s.sale_amount_cents), 0),
        'entry_cents', coalesce(sum(s.entry_cents), 0))
      from public.sales s where s.store_id = v_scope and s.status <> 'cancelled' and s.created_at >= v_from and s.created_at < v_to),
    -- Entries received that day, whatever the sale's status now (the money came in).
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('method', x.method, 'count', x.n, 'amount_cents', x.cents)), '[]'::jsonb)
      from (select coalesce(s.entry_paid_method, 'other') as method, count(*) as n, sum(s.entry_cents) as cents
            from public.sales s
            where s.store_id = v_scope and s.entry_status = 'paid' and s.entry_paid_at >= v_from and s.entry_paid_at < v_to
            group by 1) x),
    -- Installments received that day: amount actually paid (with late charges) when recorded.
    'installments', (select coalesce(jsonb_agg(jsonb_build_object('method', x.method, 'count', x.n, 'amount_cents', x.cents)), '[]'::jsonb)
      from (select coalesce(i.paid_method, 'other') as method, count(*) as n, sum(coalesce(i.paid_amount_cents, i.amount_cents)) as cents
            from public.installments i
            where i.store_id = v_scope and i.status = 'paid' and i.paid_at >= v_from and i.paid_at < v_to
            group by 1) x),
    -- Renegotiation (agreement) installments received that day: no paid method column on this table.
    'agreement_installments', (select jsonb_build_object('count', count(*), 'amount_cents', coalesce(sum(coalesce(a.paid_amount_cents, a.amount_cents)), 0))
      from public.agreement_installments a
      where a.store_id = v_scope and a.status = 'paid' and a.paid_at >= v_from and a.paid_at < v_to),
    -- Sales cancelled that day: sales has no cancelled_at, the moment is the 'sale.cancelled' audit event.
    'cancellations', (select jsonb_build_object('count', count(*), 'amount_cents', coalesce(sum(s.sale_amount_cents), 0))
      from public.sales s
      where s.store_id = v_scope and s.status = 'cancelled' and exists (
        select 1 from public.audit_events e
        where e.store_id = v_scope and e.event_type = 'sale.cancelled' and e.created_at >= v_from and e.created_at < v_to
          and e.details->>'sale_id' = s.id::text)),
    -- Payouts to the store: generated that day (not cancelled) and completed that day.
    'payouts_created', (select jsonb_build_object('count', count(*), 'amount_cents', coalesce(sum(p.amount_cents), 0))
      from public.store_payouts p where p.store_id = v_scope and p.status <> 'cancelled' and p.created_at >= v_from and p.created_at < v_to),
    'payouts_completed', (select jsonb_build_object('count', count(*), 'amount_cents', coalesce(sum(p.amount_cents), 0))
      from public.store_payouts p where p.store_id = v_scope and p.status = 'completed' and p.completed_at >= v_from and p.completed_at < v_to),
    -- Sales of the day per seller: who created the application, same attribution as store_team_performance.
    'sellers', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n, 'amount_cents', x.cents) order by x.cents desc), '[]'::jsonb)
      from (select coalesce(m.display_name, u.email::text, 'Sem vendedor') as name, count(*) as n, sum(s.sale_amount_cents) as cents
            from public.sales s
            join public.applications ap on ap.id = s.application_id
            left join public.user_memberships m on m.user_id = ap.created_by and m.store_id = v_scope
            left join auth.users u on u.id = ap.created_by
            where s.store_id = v_scope and s.status <> 'cancelled' and s.created_at >= v_from and s.created_at < v_to
            group by ap.created_by, 1) x)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.store_daily_cash(uuid, date) from public, anon;
grant execute on function public.store_daily_cash(uuid, date) to authenticated;
