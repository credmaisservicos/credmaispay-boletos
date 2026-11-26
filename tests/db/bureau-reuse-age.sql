do $$
declare
  v_admin uuid := gen_random_uuid();
  v_report uuid := gen_random_uuid();
  v_cpf text := '39211234012';
  v_items text[] := array['test_item'];
begin
  insert into auth.users(id, email) values (v_admin, v_admin || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_admin, 'operator', 'admin');
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_admin, 'aal', 'aal2')::text, true);

  set local role authenticated;
  perform public.set_bureau_reuse_days(90);
  begin
    perform public.set_bureau_reuse_days(91);
    raise exception 'reuse setting above 90 days was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_bureau_settings_full(0, false, array[]::text[], 91);
    raise exception 'combined settings accepted reuse above 90 days';
  exception when invalid_parameter_value then null;
  end;
  reset role;

  begin
    update public.platform_settings set bureau_reuse_days = 91 where singleton;
    raise exception 'the settings table allowed an invalid reuse window';
  exception when check_violation then null;
  end;
  if (select bureau_reuse_days from public.platform_settings where singleton) is distinct from 90 then
    raise exception 'failed operations changed the reuse window';
  end if;

  insert into public.bureau_consultations(id, requested_by, source, document_type, document, items, item_prices, status, results, purpose, consent_at, created_at, finished_at)
  values (v_report, v_admin, 'operator', 'cpf', v_cpf, v_items, '{}', 'concluido', '[{"item":"test_item"}]', 'Análise de crédito de cliente',
    now() - interval '89 days', now() - interval '89 days', now() - interval '89 days');
  if (select id from private.bureau_reuse_source(v_cpf, v_items, 90)) is distinct from v_report then
    raise exception 'fresh enough report was not reusable';
  end if;
  if (select id from private.bureau_reuse_source(v_cpf, v_items, 0)) is not null then
    raise exception 'reuse used a saved report when turned off';
  end if;
  update public.bureau_consultations set finished_at = now() - interval '91 days' where id = v_report;
  if (select id from private.bureau_reuse_source(v_cpf, v_items, 365)) is not null then
    raise exception 'a call with a legacy window reused a report older than 90 days';
  end if;
end;
$$;
