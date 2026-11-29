-- The commission-in-price pilot is switched per store by an operator administrator with a recent MFA, and audited.
do $$
declare
  v_admin uuid := gen_random_uuid();
  v_analyst uuid := gen_random_uuid();
  v_store uuid := gen_random_uuid();
  v_claims jsonb;
begin
  insert into auth.users(id, email) values (v_admin, v_admin || '@example.invalid'), (v_analyst, v_analyst || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_admin, 'operator', 'admin'), (v_analyst, 'operator', 'analyst');
  insert into auth.mfa_factors(id, user_id, status, factor_type, created_at, updated_at)
  values (gen_random_uuid(), v_admin, 'verified', 'totp', now(), now()), (gen_random_uuid(), v_analyst, 'verified', 'totp', now(), now());
  insert into public.stores(id, slug, name) values (v_store, 'commission-price-' || v_store, 'Loja QA');

  v_claims := jsonb_build_object('role', 'authenticated', 'aal', 'aal2', 'sub', v_analyst,
    'amr', jsonb_build_array(jsonb_build_object('method', 'mfa/totp', 'timestamp', floor(extract(epoch from now())))));
  perform set_config('request.jwt.claims', v_claims::text, true);
  set local role authenticated;
  if public.store_commission_in_price_enabled(v_store) then raise exception 'pilot starts enabled'; end if;
  begin
    perform public.set_store_commission_in_price(v_store, true);
    raise exception 'a non-administrator enabled the pilot';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_set(v_claims, '{sub}', to_jsonb(v_admin))::text, true);
  perform public.set_store_commission_in_price(v_store, true);
  perform public.set_store_commission_in_price(v_store, true);
  if not public.store_commission_in_price_enabled(v_store) then raise exception 'administrator could not enable the pilot'; end if;
  perform public.set_store_commission_in_price(v_store, false);
  if public.store_commission_in_price_enabled(v_store) then raise exception 'administrator could not disable the pilot'; end if;
  reset role;

  if (select count(*) from public.audit_events where store_id = v_store and event_type = 'store.commission_in_price') <> 2 then
    raise exception 'each real change is audited once';
  end if;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin
    perform public.store_commission_in_price_enabled(v_store);
    raise exception 'anonymous read the pilot state';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;
