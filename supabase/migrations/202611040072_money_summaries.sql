-- Money totals computed in the database. The pages used to load rows and sum them in the app, but the
-- API returns at most 1000 rows per request (PGRST_DB_MAX_ROWS), so large stores got silently wrong totals.
-- Read-only; same scope rule as billing_summary (operators: any store; store users: only their own).

-- Store totals: sold (not cancelled), open and overdue installments, payouts done and pending, with counts.
create function public.store_money_summary(p_store_id uuid)
returns table (sale_count bigint, sold_cents bigint, open_count bigint, open_cents bigint, overdue_cents bigint, paid_out_cents bigint, to_pay_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_scope is null then raise exception 'store required' using errcode = '22023'; end if;
  return query select
    s.sale_count, s.sold_cents, i.open_count, i.open_cents, i.overdue_cents, p.paid_out_cents, p.to_pay_cents
  from (select count(*)::bigint as sale_count, coalesce(sum(x.sale_amount_cents), 0)::bigint as sold_cents
          from public.sales x where x.store_id = v_scope and x.status <> 'cancelled') s,
       (select count(*)::bigint as open_count, coalesce(sum(x.amount_cents), 0)::bigint as open_cents,
               coalesce(sum(x.amount_cents) filter (where x.due_on < v_today), 0)::bigint as overdue_cents
          from public.installments x where x.store_id = v_scope and x.status not in ('paid', 'cancelled')) i,
       (select coalesce(sum(x.amount_cents) filter (where x.status = 'completed'), 0)::bigint as paid_out_cents,
               coalesce(sum(x.amount_cents) filter (where x.status not in ('completed', 'cancelled')), 0)::bigint as to_pay_cents
          from public.store_payouts x where x.store_id = v_scope) p;
end;
$$;

-- Sales since a moment (today's TV tiles). p_store_id null = all stores (operators only).
create function public.sales_since_summary(p_since timestamptz, p_store_id uuid default null)
returns table (sale_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
begin
  return query select count(*)::bigint, coalesce(sum(s.sale_amount_cents), 0)::bigint
    from public.sales s
    where s.created_at >= p_since and s.status <> 'cancelled' and (v_scope is null or s.store_id = v_scope);
end;
$$;

-- Credit bureau month: what stores were charged (net of refunds) and what the provider cost (operators only).
create function public.bureau_period_summary(p_from timestamptz, p_to timestamptz)
returns table (store_count bigint, charged_cents bigint, store_cost_cents bigint, operator_count bigint, operator_cost_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then raise exception 'access denied' using errcode = '42501'; end if;
  return query select
    count(*) filter (where b.source = 'store')::bigint,
    coalesce(sum(b.charged_cents - b.refunded_cents) filter (where b.source = 'store'), 0)::bigint,
    coalesce(sum(b.provider_cost_cents) filter (where b.source = 'store'), 0)::bigint,
    count(*) filter (where b.source = 'operator')::bigint,
    coalesce(sum(b.provider_cost_cents) filter (where b.source = 'operator'), 0)::bigint
  from public.bureau_consultations b
  where b.created_at >= p_from and b.created_at < p_to and b.status <> 'processando';
end;
$$;

revoke all on function public.store_money_summary(uuid) from public, anon;
revoke all on function public.sales_since_summary(timestamptz, uuid) from public, anon;
revoke all on function public.bureau_period_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.store_money_summary(uuid) to authenticated;
grant execute on function public.sales_since_summary(timestamptz, uuid) to authenticated;
grant execute on function public.bureau_period_summary(timestamptz, timestamptz) to authenticated;
