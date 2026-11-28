do $$
declare
  v_actor uuid := gen_random_uuid();
  v_role text;
  v_scope text;
  v_cpf text := '39681160090';
  v_result jsonb;
begin
  insert into auth.users(id, email) values (v_actor, v_actor || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_actor, 'operator', 'analyst');
  insert into auth.mfa_factors(id, user_id, status, factor_type, created_at, updated_at)
  values (gen_random_uuid(), v_actor, 'verified', 'totp', now(), now());
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_actor, 'aal', 'aal2')::text, true);

  foreach v_role in array array['analyst', 'finance', 'admin'] loop
    update public.user_memberships set operator_role = v_role where user_id = v_actor;
    set local role authenticated;
    foreach v_scope in array array['operador/vendas', 'operador/repasses', 'operador/relatorios', 'operador/painel', 'operador/conciliacao', 'operador/auditoria', 'operador/lojas'] loop
      if v_role = 'admin' or (v_role = 'finance' and v_scope not in ('operador/auditoria', 'operador/lojas')) then
        if public.record_data_export(v_scope, array[]::text[], 0) is not true then
          raise exception 'eligible operator role % cannot audit %', v_role, v_scope;
        end if;
      else
        begin
          perform public.record_data_export(v_scope, array[]::text[], 0);
          raise exception 'operator role % could audit %', v_role, v_scope;
        exception when insufficient_privilege then null;
        end;
      end if;
    end loop;
    if public.record_data_export('operador/cobrancas/lote/modelo',array['tipo','cpf'],20_000) is not true then
      raise exception 'eligible role % could not audit installment template',v_role;
    end if;
    begin
      perform public.record_data_export('operador/cobrancas/lote/modelo',array['tipo'],20_001);
      raise exception 'an oversized template export could be audited';
    exception when invalid_parameter_value then null;
    end;
    begin
      perform public.record_data_export('operador/cobrancas/lote/modelo',array['tipo'],500,true);
      raise exception 'the template allowed full document export';
    exception when insufficient_privilege then null;
    end;
    if v_role = 'analyst' then
      perform public.operator_payout_page();
      begin
        perform public.operator_payout_page(p_export => true);
        raise exception 'analyst could request an export from the payout RPC';
      exception when insufficient_privilege then null;
      end;
    else
      perform public.operator_payout_page(p_export => true);
    end if;
    if v_role = 'admin' then
      v_result := public.customer_data_export(v_cpf);
      if v_result ->> 'cpf' is distinct from v_cpf or not (v_result ? 'request_history') then
        raise exception 'admin export lost the customer data and request history';
      end if;
    else
      begin
        perform public.customer_data_export(v_cpf);
        raise exception 'operator role % could export personal data', v_role;
      exception when insufficient_privilege then null;
      end;
    end if;
    reset role;
  end loop;

  if (select count(*) from public.audit_events where actor_id=v_actor and event_type='data.exported'
    and details->>'scope'='operador/cobrancas/lote/modelo' and details->'filters'='["tipo"]'::jsonb
    and (details->>'row_count')::int=20_000 and not (details->>'full_document')::boolean) <> 3 then
    raise exception 'billing template audit omitted the count or leaked another filter';
  end if;
  if (select count(*) from public.audit_events where actor_id = v_actor and event_type = 'lgpd.export') <> 1 then
    raise exception 'expected one audit event from the authorized export';
  end if;
end;
$$;
