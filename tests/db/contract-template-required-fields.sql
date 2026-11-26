do $$
declare
  v_admin uuid := gen_random_uuid();
  v_previous public.contract_templates%rowtype;
  v_version integer;
  v_candidate text;
  v_field text;
begin
  select * into strict v_previous from public.contract_templates order by version desc limit 1;
  insert into auth.users(id, email) values (v_admin, v_admin || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_admin, 'operator', 'admin');
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_admin, 'aal', 'aal2')::text, true);

  set local role authenticated;
  foreach v_field in array array['total_a_prazo', 'parcelas', 'vencimentos', 'multa', 'juros', 'cet_anual', 'credora', 'documento_credora'] loop
    v_candidate := replace(v_previous.body, '{{' || v_field || '}}', 'informação retirada');
    begin
      perform public.save_contract_template(v_candidate);
      raise exception 'saved without the % field', v_field;
    exception when invalid_parameter_value then null;
    end;
  end loop;
  v_version := public.save_contract_template(v_previous.body || chr(10) || 'Alteração validada em teste local.');
  reset role;

  if v_version is distinct from v_previous.version + 1 or
    (select body from public.contract_templates where version = v_previous.version) is distinct from v_previous.body or
    not exists(select 1 from public.audit_events where actor_id = v_admin and event_type = 'contract.template_saved' and details->>'version' = v_version::text) then
    raise exception 'contract versioning or audit history changed';
  end if;
end;
$$;
