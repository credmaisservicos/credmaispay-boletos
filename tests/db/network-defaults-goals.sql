-- requires: store-network-overview.sql
-- The overview fixture leaves two active credit sales in the branch created on 2026-11-25.
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
set local role authenticated;
do $$declare v_target bigint; v_done bigint; begin
  if (select count(*) from public.network_store_defaults()) <> 2 then raise exception 'defaults list outside the network'; end if;
  if public.apply_network_store_defaults(array[current_setting('qa.net.branch')::uuid], true, 5000) <> 1 then raise exception 'defaults not applied'; end if;
  begin
    perform public.apply_network_store_defaults(array[current_setting('qa.net.other')::uuid], true, null);
    raise exception 'defaults applied outside the network';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_network_store_defaults(array[current_setting('qa.net.branch')::uuid], null, null);
    raise exception 'empty defaults accepted';
  exception when invalid_parameter_value then null; end;

  perform public.set_network_goal(current_setting('qa.net.branch')::uuid, date_trunc('month', current_date)::date, 100000);
  perform public.set_network_goal(current_setting('qa.net.branch')::uuid, date_trunc('month', current_date)::date, 120000);
  select g.target_cents into v_target from public.network_goals(current_date) g where g.store_id = current_setting('qa.net.branch')::uuid;
  if v_target <> 120000 then raise exception 'goal not updated: %', v_target; end if;
  select g.done_cents into v_done from public.network_goals('2026-11-01') g where g.store_id = current_setting('qa.net.branch')::uuid;
  if v_done <> 30000 then raise exception 'goal progress of November is %', v_done; end if;
  begin
    perform public.set_network_goal(current_setting('qa.net.other')::uuid, current_date, 1000);
    raise exception 'goal set outside the network';
  exception when insufficient_privilege then null; end;
  perform public.set_network_goal(current_setting('qa.net.branch')::uuid, date_trunc('month', current_date)::date, null);
  if (select g.target_cents from public.network_goals(current_date) g where g.store_id = current_setting('qa.net.branch')::uuid) is not null then
    raise exception 'goal not removed';
  end if;
end$$;
reset role;
do $$begin
  if not (select staff_sees_own_only from public.stores where id = current_setting('qa.net.branch')::uuid)
    or (select low_balance_cents from public.store_credit_balances where store_id = current_setting('qa.net.branch')::uuid) <> 5000 then
    raise exception 'branch defaults not saved';
  end if;
end$$;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$begin
  begin perform public.network_goals(current_date); raise exception 'branch admin read network goals';
  exception when insufficient_privilege then null; end;
end$$;
reset role;
