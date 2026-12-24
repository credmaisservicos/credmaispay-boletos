CREATE OR REPLACE FUNCTION public.set_network_goal(p_store uuid, p_month date, p_target_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
