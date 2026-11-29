-- A new request with other values replaces the pending one for the same setting; the second administrator approves it.
do $$
declare
  v_admin uuid := gen_random_uuid(); v_reviewer uuid := gen_random_uuid();
  v_claims jsonb; v_pending integer; v_request uuid; v_result text;
begin
  insert into auth.users(id, email) values (v_admin, v_admin || '@example.invalid'), (v_reviewer, v_reviewer || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_admin, 'operator', 'admin'), (v_reviewer, 'operator', 'admin');
  insert into auth.mfa_factors(id, user_id, status, factor_type, created_at, updated_at)
  values (gen_random_uuid(), v_admin, 'verified', 'totp', now(), now()), (gen_random_uuid(), v_reviewer, 'verified', 'totp', now(), now());
  update public.platform_settings set auto_approve_enabled = false, auto_approve_max_cents = 100000, auto_approve_min_paid = 3 where singleton;

  v_claims := jsonb_build_object('role', 'authenticated', 'aal', 'aal2', 'sub', v_admin,
    'amr', jsonb_build_array(jsonb_build_object('method', 'mfa/totp', 'timestamp', floor(extract(epoch from now())))));
  perform set_config('request.jwt.claims', v_claims::text, true);
  set local role authenticated;
  if public.set_auto_approval(true, 50000, 3) <> 'awaiting_second' then raise exception 'first request not recorded'; end if;
  if public.set_auto_approval(true, 80000, 4) <> 'awaiting_second' then raise exception 'second request not recorded'; end if;
  if public.set_auto_approval(true, 80000, 4) <> 'awaiting_second' then raise exception 'repeated request changed state'; end if;
  reset role;

  select count(*) into v_pending from private.dual_approvals where action = 'setting:automatic' and approved_at is null and invalidated_at is null;
  if v_pending <> 1 then raise exception 'expected one pending request, found %', v_pending; end if;
  select id into v_request from private.dual_approvals where action = 'setting:automatic' and approved_at is null and invalidated_at is null;
  if (select (review_details->'after'->>'auto_approve_max_cents')::bigint from private.dual_approvals where id = v_request) <> 80000 then
    raise exception 'the latest values did not replace the pending request';
  end if;
  if not exists (select 1 from public.audit_events where event_type = 'finance.dual_approval_invalidated' and details->>'reason' = 'superseded') then
    raise exception 'replacement not audited';
  end if;

  perform set_config('request.jwt.claims', jsonb_set(v_claims, '{sub}', to_jsonb(v_reviewer))::text, true);
  set local role authenticated;
  v_result := public.approve_financial_settings(v_request);
  reset role;
  if v_result not in ('approved', 'scheduled') then raise exception 'second approval failed: %', v_result; end if;
  if not exists (select 1 from public.platform_settings where singleton and auto_approve_enabled and auto_approve_max_cents = 80000 and auto_approve_min_paid = 4) then
    raise exception 'approved values were not applied';
  end if;
end $$;
