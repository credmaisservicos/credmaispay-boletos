-- Wave 4: store benchmarks (segment average, own refusal reasons, sales pace, approvals expiring),
-- operator cash forecast and operation goal.

create or replace function public.store_benchmarks()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_segment text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_month date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  v_last date := (date_trunc('month', (now() at time zone 'America/Sao_Paulo')) - interval '1 month')::date;
  v_day integer := extract(day from (now() at time zone 'America/Sao_Paulo'))::integer;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select segment into v_segment from public.stores where id = v_store;
  return jsonb_build_object(
    'segment', v_segment,
    'store_ticket_cents', (select coalesce(round(avg(sale_amount_cents)), 0) from public.sales where store_id = v_store and status <> 'cancelled' and created_at > now() - interval '90 days'),
    'segment_ticket_cents', (select coalesce(round(avg(s.sale_amount_cents)), 0) from public.sales s join public.stores st on st.id = s.store_id where st.segment is not distinct from v_segment and s.status <> 'cancelled' and s.created_at > now() - interval '90 days' and st.slug not like 'loja-teste-qa-%'),
    'store_approval', (select case when count(*) = 0 then null else round(count(*) filter (where status in ('approved', 'sale_completed'))::numeric / count(*), 3) end from public.applications where store_id = v_store and status in ('approved', 'sale_completed', 'rejected') and submitted_at > now() - interval '90 days'),
    'segment_approval', (select case when count(*) = 0 then null else round(count(*) filter (where a.status in ('approved', 'sale_completed'))::numeric / count(*), 3) end from public.applications a join public.stores st on st.id = a.store_id where st.segment is not distinct from v_segment and a.status in ('approved', 'sale_completed', 'rejected') and a.submitted_at > now() - interval '90 days' and st.slug not like 'loja-teste-qa-%'),
    'refusal_reasons', coalesce((select jsonb_agg(x) from (select jsonb_build_object('reason', left(trim(d.reason), 80), 'count', count(*)) as x from public.application_decisions d
      where d.store_id = v_store and d.action = 'rejected' and d.reason is not null and d.created_at > now() - interval '180 days' group by left(trim(d.reason), 80) order by count(*) desc limit 5) q), '[]'::jsonb),
    'month_to_date_cents', (select coalesce(sum(sale_amount_cents), 0) from public.sales where store_id = v_store and status <> 'cancelled' and (created_at at time zone 'America/Sao_Paulo')::date >= v_month),
    'last_month_same_day_cents', (select coalesce(sum(sale_amount_cents), 0) from public.sales where store_id = v_store and status <> 'cancelled'
      and (created_at at time zone 'America/Sao_Paulo')::date >= v_last and (created_at at time zone 'America/Sao_Paulo')::date < v_last + v_day),
    'approvals_expiring', (select count(*) from public.applications a cross join lateral (select x.valid_until from public.application_decisions x where x.application_id = a.id and x.action = 'approved' order by x.created_at desc limit 1) d
      where a.store_id = v_store and a.status = 'approved' and d.valid_until between v_today and v_today + 3),
    'receivable_30', (select coalesce(sum(cents), 0) from public.store_receivables_calendar() where not late and month < v_month + interval '1 month'),
    'receivable_60', (select coalesce(sum(cents), 0) from public.store_receivables_calendar() where not late and month < v_month + interval '2 months'),
    'receivable_90', (select coalesce(sum(cents), 0) from public.store_receivables_calendar() where not late and month < v_month + interval '3 months')
  );
end; $$;
revoke all on function public.store_benchmarks() from public, anon;
grant execute on function public.store_benchmarks() to authenticated;

create or replace function public.operator_cash_forecast()
returns table (month date, installments_cents bigint, agreements_cents bigint, overdue_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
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
revoke all on function public.operator_cash_forecast() from public, anon;
grant execute on function public.operator_cash_forecast() to authenticated;

alter table public.platform_settings add column operation_goal_cents bigint check (operation_goal_cents is null or operation_goal_cents between 1 and 99999999999);
grant select (operation_goal_cents) on public.platform_settings to authenticated;
create or replace function public.set_operation_goal(p_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings set operation_goal_cents = case when coalesce(p_cents, 0) > 0 then p_cents end, updated_by = (select auth.uid()), updated_at = now() where singleton;
end; $$;
revoke all on function public.set_operation_goal(bigint) from public, anon;
grant execute on function public.set_operation_goal(bigint) to authenticated;
