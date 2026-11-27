create table private.store_portfolio_snapshots (
  store_id uuid not null references public.stores(id),
  month_start date not null,
  captured_at timestamptz not null,
  open_cents bigint not null check(open_cents>=0),
  overdue_cents bigint not null check(overdue_cents between 0 and open_cents),
  late_customers bigint not null check(late_customers>=0),
  primary key (store_id,month_start),
  check(month_start=date_trunc('month',captured_at at time zone 'America/Sao_Paulo')::date)
);
alter table private.store_portfolio_snapshots enable row level security;
create policy store_portfolio_snapshots_own_read on private.store_portfolio_snapshots for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('financeiro_ler')));
revoke all on private.store_portfolio_snapshots from public,anon,authenticated,service_role;

-- Match the store's overdue list, substituting active agreement installments for the originals.
create function private.store_portfolio_positions(p_stores uuid[],p_day date)
returns table(store_id uuid,open_cents bigint,overdue_cents bigint,late_customers bigint)
language sql stable set search_path='' as $$
  with obligations as (
    select s.store_id,s.application_id,i.amount_cents,i.due_on from public.installments i
    join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
    where i.store_id=any(p_stores) and s.status='active' and i.status not in ('paid','cancelled') and i.agreement_id is null
    union all
    select s.store_id,s.application_id,i.amount_cents,i.due_on from public.agreement_installments i
    join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
    join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
    where i.store_id=any(p_stores) and s.status='active' and a.status='active' and i.status not in ('paid','cancelled')
  ), metrics as (
    select o.store_id,coalesce(sum(o.amount_cents),0)::bigint open_cents,
      coalesce(sum(o.amount_cents) filter(where o.due_on<p_day),0)::bigint overdue_cents,
      count(distinct a.customer_id) filter(where o.due_on<p_day) late_customers
    from obligations o join public.applications a on a.id=o.application_id and a.store_id=o.store_id group by o.store_id
  )
  select st.id,coalesce(m.open_cents,0),coalesce(m.overdue_cents,0),coalesce(m.late_customers,0)
  from unnest(p_stores) st(id) left join metrics m on m.store_id=st.id;
$$;

create function public.capture_store_portfolio_months()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_now timestamptz:=now();
  v_date date:=(v_now at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_date::timestamp)::date;
  v_batch uuid[];
  v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'portfolio worker required' using errcode='42501'; end if;
  select array_agg(p.id order by p.id) into v_batch from (
    select s.id from public.stores s where s.active and not exists(
      select 1 from private.store_portfolio_snapshots h where h.store_id=s.id and h.month_start=v_month)
    order by s.id limit 200 for update of s skip locked
  ) p;
  if v_batch is null then return 0; end if;
  insert into private.store_portfolio_snapshots(store_id,month_start,captured_at,open_cents,overdue_cents,late_customers)
  select p.store_id,v_month,v_now,p.open_cents,p.overdue_cents,p.late_customers from private.store_portfolio_positions(v_batch,v_date) p
  on conflict(store_id,month_start) do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;

create function public.store_portfolio_history()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_store uuid:=private.store_module_access('financeiro_ler');
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_today::timestamp)::date;
begin
  if coalesce(public.store_billing_block(v_store),true) then raise exception 'portfolio read access required' using errcode='42501'; end if;
  return jsonb_build_object('current',(select to_jsonb(p)-'store_id' from private.store_portfolio_positions(array[v_store],v_today) p),
    'months',(select jsonb_agg(jsonb_build_object('month',m.month_start,'captured_at',h.captured_at,'open_cents',h.open_cents,
      'overdue_cents',h.overdue_cents,'late_customers',h.late_customers) order by m.month_start desc)
    from (select (v_month-make_interval(months=>k))::date month_start from generate_series(0,11) k) m
    left join private.store_portfolio_snapshots h on h.store_id=v_store and h.month_start=m.month_start));
end;
$$;

revoke all on function private.store_portfolio_positions(uuid[],date),public.capture_store_portfolio_months(),public.store_portfolio_history()
  from public,anon,authenticated,service_role;
grant execute on function public.capture_store_portfolio_months() to service_role;
grant execute on function public.store_portfolio_history() to authenticated;
notify pgrst,'reload schema';
