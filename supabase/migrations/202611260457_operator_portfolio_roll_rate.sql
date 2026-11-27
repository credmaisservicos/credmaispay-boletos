create table private.operator_roll_snapshots (
  store_id uuid not null references public.stores(id),
  month_start date not null,
  captured_at timestamptz not null,
  segment text,
  primary key(store_id,month_start),
  check(month_start=date_trunc('month',captured_at at time zone 'America/Sao_Paulo')::date)
);
create index operator_roll_snapshot_month_idx on private.operator_roll_snapshots(month_start,segment,store_id);
alter table private.operator_roll_snapshots enable row level security;
create policy operator_roll_snapshot_read on private.operator_roll_snapshots for select to authenticated using ((select private.is_operator()));
revoke all on private.operator_roll_snapshots from public,anon,authenticated,service_role;

create table private.operator_roll_items (
  store_id uuid not null,
  month_start date not null,
  item_kind text not null check(item_kind in ('installment','agreement')),
  item_id uuid not null,
  bucket integer not null check(bucket between 0 and 5),
  amount_cents bigint not null check(amount_cents>0),
  primary key(store_id,month_start,item_kind,item_id),
  foreign key(store_id,month_start) references private.operator_roll_snapshots(store_id,month_start)
);
alter table private.operator_roll_items enable row level security;
create policy operator_roll_items_read on private.operator_roll_items for select to authenticated using ((select private.is_operator()));
revoke all on private.operator_roll_items from public,anon,authenticated,service_role;

create function public.capture_operator_portfolio_months()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_now timestamptz:=now();
  v_date date:=(v_now at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_date::timestamp)::date;
  v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'portfolio worker required' using errcode='42501'; end if;
  with candidates as materialized (
    select s.id,s.segment from public.stores s where s.active and not exists(
      select 1 from private.operator_roll_snapshots h where h.store_id=s.id and h.month_start=v_month)
    order by s.id limit 50
  ), captured as (
    insert into private.operator_roll_snapshots(store_id,month_start,captured_at,segment)
    select c.id,v_month,v_now,c.segment from candidates c on conflict(store_id,month_start) do nothing returning store_id
  ), observed as (
    insert into private.operator_roll_items(store_id,month_start,item_kind,item_id,bucket,amount_cents)
    select i.store_id,v_month,i.item_kind,i.item_id,private.operator_portfolio_bucket(v_date-i.due_on),i.amount_cents
    from private.operator_portfolio_items(array(select store_id from captured)) i
  ) select count(*) into v_count from captured;
  return v_count;
end;
$$;

create function public.operator_portfolio_roll_rate(p_store_id uuid,p_segment text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_month date:=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_segment is not null and p_segment !~ '^[a-z0-9_-]{1,40}$' then raise exception 'invalid portfolio segment' using errcode='22023'; end if;
  return (
    with pairs as (
      select (v_month-make_interval(months=>k+1))::date previous_month,(v_month-make_interval(months=>k))::date next_month from generate_series(0,10) k
    ), units as materialized (
      select m.previous_month,m.next_month,p.store_id from pairs m
      join private.operator_roll_snapshots p on p.month_start=m.previous_month
      join private.operator_roll_snapshots n on n.store_id=p.store_id and n.month_start=m.next_month
      where (p_store_id is null or p.store_id=p_store_id) and (p_segment is null or p.segment=p_segment)
    ), transitions as (
      select u.previous_month,p.bucket source_bucket,coalesce(n.bucket,6) destination_bucket,count(*) item_count,sum(p.amount_cents) opening_cents
      from units u join private.operator_roll_items p on p.store_id=u.store_id and p.month_start=u.previous_month
      left join private.operator_roll_items n on n.store_id=u.store_id and n.month_start=u.next_month and n.item_kind=p.item_kind and n.item_id=p.item_id
      group by u.previous_month,p.bucket,coalesce(n.bucket,6)
    ) select jsonb_build_object('months',jsonb_agg(jsonb_build_object('previous_month',m.previous_month,'next_month',m.next_month,
      'unit_count',(select count(*) from units u where u.previous_month=m.previous_month),
      'transitions',coalesce((select jsonb_agg((to_jsonb(t)-'previous_month') order by t.source_bucket,t.destination_bucket)
        from transitions t where t.previous_month=m.previous_month),'[]'::jsonb)) order by m.next_month desc)) from pairs m
  );
end;
$$;

revoke all on function public.capture_operator_portfolio_months(),public.operator_portfolio_roll_rate(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.capture_operator_portfolio_months() to service_role;
grant execute on function public.operator_portfolio_roll_rate(uuid,text) to authenticated;
notify pgrst,'reload schema';
