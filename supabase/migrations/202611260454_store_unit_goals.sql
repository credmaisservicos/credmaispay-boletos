create table private.store_unit_approval_goals (
  store_id uuid not null references public.stores(id),
  month date not null check(isfinite(month) and extract(day from month)=1),
  target_bps integer not null check(target_bps between 0 and 10000),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key(store_id,month)
);
alter table private.store_unit_approval_goals enable row level security;
create policy store_unit_approval_goals_own_read on private.store_unit_approval_goals for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('financeiro_ler')));
revoke all on private.store_unit_approval_goals from public,anon,authenticated,service_role;

create function public.store_unit_goals(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_store uuid:=private.store_module_access('financeiro_ler');
  v_from timestamptz;
  v_to timestamptz;
begin
  if coalesce(public.store_billing_block(v_store),true) then raise exception 'unit goals access required' using errcode='42501'; end if;
  if p_month is null or not isfinite(p_month) or p_month<date '0001-01-01' or extract(day from p_month)<>1 then
    raise exception 'invalid unit goals month' using errcode='22023'; end if;
  v_from:=p_month::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_month+interval '1 month') at time zone 'America/Sao_Paulo';
  return jsonb_build_object('sales_cents',(select coalesce(sum(s.sale_amount_cents),0) from public.sales s
    where s.store_id=v_store and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to),
    'target_sales_cents',(select g.target_cents from public.store_goals g where g.store_id=v_store and g.month=p_month and g.user_id is null),
    'target_approval_bps',(select g.target_bps from private.store_unit_approval_goals g where g.store_id=v_store and g.month=p_month))
    || (select jsonb_build_object('decided',count(*),'approved',count(*) filter(where d.action='approved')) from public.application_decisions d
      where d.store_id=v_store and d.action in ('approved','rejected') and d.created_at>=v_from and d.created_at<v_to);
end;
$$;

create function public.save_store_unit_goals(p_store uuid,p_month date,p_sales_cents bigint,p_approval_bps integer,
  p_expected_sales_cents bigint,p_expected_approval_bps integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=private.store_module_access('financeiro_ler');
  v_actor uuid:=(select auth.uid());
  v_current_month date:=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
  v_sale_goal public.store_goals;
  v_approval_bps integer;
begin
  if p_store is distinct from v_store or v_actor is null or not (select private.is_store_admin()) or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'unit goal owner required' using errcode='42501'; end if;
  if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1 or p_month<v_current_month
    or p_sales_cents not between 1 and 99999999999 or p_approval_bps not between 0 and 10000 then
    raise exception 'invalid unit goal values' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('store-unit-goals:'||v_store||':'||p_month,0));
  select * into v_sale_goal from public.store_goals g where g.store_id=v_store and g.month=p_month and g.user_id is null for update;
  select target_bps into v_approval_bps from private.store_unit_approval_goals g where g.store_id=v_store and g.month=p_month;
  if p_sales_cents is not distinct from v_sale_goal.target_cents and p_approval_bps is not distinct from v_approval_bps then return true; end if;
  if p_expected_sales_cents is distinct from v_sale_goal.target_cents or p_expected_approval_bps is distinct from v_approval_bps then
    raise exception 'unit goal state changed' using errcode='P4092'; end if;
  if p_sales_cents is distinct from v_sale_goal.target_cents then
    if p_sales_cents is null then
      delete from public.store_goals where id=v_sale_goal.id and store_id=v_store;
    elsif v_sale_goal.id is null then
      begin
        insert into public.store_goals(store_id,month,target_cents,created_by) values(v_store,p_month,p_sales_cents,v_actor);
      exception when unique_violation then raise exception 'unit goal state changed' using errcode='P4092'; end;
    else
      update public.store_goals set target_cents=p_sales_cents where id=v_sale_goal.id and store_id=v_store;
    end if;
  end if;
  if p_approval_bps is distinct from v_approval_bps then
    if p_approval_bps is null then delete from private.store_unit_approval_goals where store_id=v_store and month=p_month;
    else
      insert into private.store_unit_approval_goals(store_id,month,target_bps,updated_by) values(v_store,p_month,p_approval_bps,v_actor)
      on conflict(store_id,month) do update set target_bps=excluded.target_bps,updated_by=excluded.updated_by,updated_at=now();
    end if;
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'store_unit_goal.changed',jsonb_build_object('month',p_month,
    'before',jsonb_build_object('sales_cents',v_sale_goal.target_cents,'approval_bps',v_approval_bps),
    'after',jsonb_build_object('sales_cents',p_sales_cents,'approval_bps',p_approval_bps)));
  return true;
end;
$$;

revoke all on function public.store_unit_goals(date),public.save_store_unit_goals(uuid,date,bigint,integer,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function public.store_unit_goals(date),public.save_store_unit_goals(uuid,date,bigint,integer,bigint,integer) to authenticated;
notify pgrst,'reload schema';
