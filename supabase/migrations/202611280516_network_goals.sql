-- Monthly goal of each unit set by the network administration, side by side with what each unit sold.
-- Same row the unit already uses (store_goals with user_id null) and the same count as the unit insights:
-- credit sales not cancelled, created in the Brasília month.

create function public.network_goals(p_month date)
returns table (store_id uuid, target_cents bigint, done_cents bigint, sales bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_month date := date_trunc('month', coalesce(p_month, (now() at time zone 'America/Sao_Paulo')::date))::date;
begin
  if not exists (select 1 from private.network_units()) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if v_month < date '2020-01-01' or v_month > date '2100-01-01' then raise exception 'invalid month' using errcode = '22023'; end if;
  return query
  select u.store_id,
    (select g.target_cents from public.store_goals g where g.store_id = u.store_id and g.month = v_month and g.user_id is null),
    coalesce(x.cents, 0)::bigint, coalesce(x.n, 0)::bigint
  from private.network_units() u
  left join lateral (
    select sum(s.sale_amount_cents) as cents, count(*) as n from public.sales s
    where s.store_id = u.store_id and s.status <> 'cancelled'
      and s.created_at >= v_month::timestamp at time zone 'America/Sao_Paulo'
      and s.created_at < (v_month + interval '1 month')::timestamp at time zone 'America/Sao_Paulo'
  ) x on true;
end; $$;

-- A NULL target removes the unit goal of that month.
create function public.set_network_goal(p_store uuid, p_month date, p_target_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_month date := date_trunc('month', p_month)::date;
begin
  if p_store is null or not exists (select 1 from private.network_units() u where u.store_id = p_store) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  -- Same rule as the unit screen: the current month onward.
  if p_month is null or v_month < date_trunc('month', (now() at time zone 'America/Sao_Paulo')::date)::date or v_month > date '2100-01-01'
    or (p_target_cents is not null and p_target_cents not between 1 and 99999999999) then
    raise exception 'invalid goal' using errcode = '22023';
  end if;
  -- Same lock as the unit goals screen (save_store_unit_goals), so both never overwrite each other mid-way.
  perform pg_advisory_xact_lock(hashtextextended('store-unit-goals:' || p_store::text || ':' || v_month::text, 0));
  if p_target_cents is null then
    delete from public.store_goals where store_id = p_store and month = v_month and user_id is null;
  else
    update public.store_goals set target_cents = p_target_cents where store_id = p_store and month = v_month and user_id is null;
    if not found then
      insert into public.store_goals (store_id, month, user_id, target_cents, created_by) values (p_store, v_month, null, p_target_cents, (select auth.uid()));
    end if;
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store, (select auth.uid()), 'network.goal_set', jsonb_build_object('month', v_month, 'target_cents', p_target_cents));
end; $$;

revoke all on function public.network_goals(date), public.set_network_goal(uuid, date, bigint) from public, anon;
grant execute on function public.network_goals(date), public.set_network_goal(uuid, date, bigint) to authenticated;
