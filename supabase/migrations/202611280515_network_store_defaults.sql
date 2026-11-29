-- Network defaults: the administration reads and applies the unit settings that the store itself controls
-- (staff visibility and the low-balance alert of credit consultations) to several units at once.

create function public.network_store_defaults()
returns table (store_id uuid, staff_sees_own_only boolean, low_balance_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.network_units()) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  return query
  select s.id, s.staff_sees_own_only, coalesce(b.low_balance_cents, 3000)::bigint
  from private.network_units() u
  join public.stores s on s.id = u.store_id
  left join public.store_credit_balances b on b.store_id = s.id
  order by s.name, s.id;
end; $$;

-- NULL keeps the current value of that setting.
create function public.apply_network_store_defaults(p_store_ids uuid[], p_staff_sees_own_only boolean, p_low_balance_cents bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[]; v_id uuid;
begin
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_store_ids, '{}')) x;
  if v_ids is null or cardinality(v_ids) > 200
    or exists (select 1 from unnest(v_ids) x where not exists (select 1 from private.network_units() u where u.store_id = x)) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if p_staff_sees_own_only is null and p_low_balance_cents is null then raise exception 'nothing to apply' using errcode = '22023'; end if;
  if p_low_balance_cents is not null and p_low_balance_cents not between 0 and 1000000 then raise exception 'invalid threshold' using errcode = '22023'; end if;
  foreach v_id in array v_ids loop
    if p_staff_sees_own_only is not null then
      update public.stores set staff_sees_own_only = p_staff_sees_own_only where id = v_id;
    end if;
    if p_low_balance_cents is not null then
      insert into public.store_credit_balances (store_id, low_balance_cents) values (v_id, p_low_balance_cents)
      on conflict (store_id) do update set low_balance_cents = excluded.low_balance_cents, updated_at = now();
    end if;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_id, (select auth.uid()), 'network.defaults_applied', jsonb_strip_nulls(jsonb_build_object(
      'staff_sees_own_only', p_staff_sees_own_only, 'low_balance_cents', p_low_balance_cents)));
  end loop;
  return cardinality(v_ids);
end; $$;

revoke all on function public.network_store_defaults(), public.apply_network_store_defaults(uuid[], boolean, bigint) from public, anon;
grant execute on function public.network_store_defaults(), public.apply_network_store_defaults(uuid[], boolean, bigint) to authenticated;
