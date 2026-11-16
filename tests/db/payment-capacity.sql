-- requires: case-followup.sql
-- Capacity analysis: declared expenses, append-only adjustments, operator-only evidence and the R$ 10 external budget.
-- Runs after case-followup.sql in the same rolled-back transaction (store owner, analyst, store and customer fixtures).
reset role;
select set_config('qa.cap.customer', gen_random_uuid()::text, true);
select set_config('qa.cap.app', gen_random_uuid()::text, true);
insert into public.customers(id, store_id, full_name, cpf, phone, email, created_by)
values (current_setting('qa.cap.customer')::uuid, current_setting('qa.case.store')::uuid, 'Capacity QA', '52998224725', '11900000999', 'cap@example.invalid', current_setting('qa.case.owner')::uuid);
insert into public.applications(id, request_key, store_id, customer_id, proposed_sale_amount_cents, proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at)
values (current_setting('qa.cap.app')::uuid, gen_random_uuid(), current_setting('qa.case.store')::uuid, current_setting('qa.cap.customer')::uuid, 10001, 1, 10001, current_date + 30, current_setting('qa.case.owner')::uuid, now());
insert into public.bureau_items(code, name, price_cents) values ('qa_a', 'QA A', 600), ('qa_b', 'QA B', 300), ('qa_c', 'QA C', 200);

-- Store: declared expenses replace as a whole, reject bad values and stay unreadable to other roles' tables.
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.case.owner'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$ begin
  perform public.save_declared_expenses(current_setting('qa.cap.app')::uuid, '[{"category":"moradia","monthly_cents":120000},{"category":"alimentacao","monthly_cents":80000}]'::jsonb);
  perform public.save_declared_expenses(current_setting('qa.cap.app')::uuid, '[{"category":"moradia","monthly_cents":130000}]'::jsonb);
  if (select count(*) from public.application_declared_expenses where application_id = current_setting('qa.cap.app')::uuid) <> 1 then raise exception 'declared expenses not replaced'; end if;
  begin perform public.save_declared_expenses(current_setting('qa.cap.app')::uuid, '[{"category":"viagens","monthly_cents":1}]'::jsonb); raise exception 'unknown category accepted'; exception when check_violation then null; end;
  begin perform public.save_declared_expenses(current_setting('qa.cap.app')::uuid, '[{"category":"moradia","monthly_cents":12.5}]'::jsonb); raise exception 'fraction accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.save_declared_expenses(current_setting('qa.cap.app')::uuid, '[{"category":"moradia","monthly_cents":-5}]'::jsonb); raise exception 'negative accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.save_declared_expenses(gen_random_uuid(), '[]'::jsonb); raise exception 'foreign application accepted'; exception when no_data_found then null; end;
  if exists (select 1 from public.application_statement_lines) or exists (select 1 from public.application_capacity_adjustments) or exists (select 1 from public.application_identity_checks) then
    raise exception 'store read operator-only evidence';
  end if;
  begin perform public.add_capacity_adjustment(current_setting('qa.cap.app')::uuid, 'income', 'renda', 'income', 500000, 'tentativa da loja'); raise exception 'store adjusted capacity'; exception when insufficient_privilege then null; end;
  begin perform public.application_external_spend(current_setting('qa.cap.app')::uuid); raise exception 'store read the spend'; exception when insufficient_privilege then null; end;
end $$;

-- Operator: audited, append-only adjustments.
reset role;
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.case.analyst'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$ declare v_id uuid; begin
  v_id := public.add_capacity_adjustment(current_setting('qa.cap.app')::uuid, 'income', 'renda', 'income', 500000, 'Holerite conferido');
  begin perform public.add_capacity_adjustment(current_setting('qa.cap.app')::uuid, 'income', 'renda', 'income', 500000, 'x'); raise exception 'short reason accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.add_capacity_adjustment(current_setting('qa.cap.app')::uuid, 'income', 'renda', 'income', null, 'sem valor'); raise exception 'income without value accepted'; exception when check_violation then null; end;
  begin perform public.add_capacity_adjustment(current_setting('qa.cap.app')::uuid, 'line', 'abc', 'inventada', null, 'categoria ruim'); raise exception 'unknown category accepted'; exception when check_violation then null; end;
  if not exists (select 1 from public.audit_events where application_id = current_setting('qa.cap.app')::uuid and event_type = 'capacity.adjusted') then raise exception 'adjustment not audited'; end if;
  if (select count(*) from public.application_capacity_adjustments where id = v_id) <> 1 then raise exception 'operator cannot read adjustment'; end if;
end $$;
reset role;
do $$ begin
  begin update public.application_capacity_adjustments set reason = 'alterado'; raise exception 'adjustment updated'; exception when object_not_in_prerequisite_state then null; end;
  begin delete from public.application_capacity_adjustments; raise exception 'adjustment deleted'; exception when object_not_in_prerequisite_state then null; end;
end $$;

select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.case.owner'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$ begin if exists (select 1 from public.application_capacity_adjustments) then raise exception 'store read adjustments'; end if; end $$;
reset role;

-- Budget: R$ 10 per proposal across concurrent or repeated pulls; the same pull in flight is not paid twice.
select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('qa.case.analyst'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$ declare a uuid; b uuid; c uuid; nonce_a uuid := gen_random_uuid(); spend jsonb; begin
  a := public.start_operator_consultation(nonce_a,current_setting('qa.cap.app')::uuid,array['qa_a'],true);
  if public.start_operator_consultation(nonce_a,current_setting('qa.cap.app')::uuid,array['qa_a'],true) <> a then raise exception 'repeat pull started a second charge'; end if;
  b := public.start_operator_consultation(gen_random_uuid(),current_setting('qa.cap.app')::uuid,array['qa_b'],true);
  spend := public.application_external_spend(current_setting('qa.cap.app')::uuid);
  if (spend ->> 'reserved_cents')::bigint <> 900 or (spend ->> 'limit_cents')::bigint <> 1000 then raise exception 'reserved spend wrong: %', spend; end if;
  begin c := public.start_operator_consultation(gen_random_uuid(),current_setting('qa.cap.app')::uuid,array['qa_c'],true); raise exception 'budget exceeded'; exception when invalid_parameter_value then
    if sqlerrm <> 'orcamento_excedido' then raise; end if;
  end;
  if (select count(*) from public.bureau_consultations where application_id = current_setting('qa.cap.app')::uuid) <> 2 then raise exception 'refused pull left a record'; end if;
end $$;

-- A failure that may have been billed stays counted (uncertain); a refusal before billing is released.
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$ declare spend jsonb; first_id uuid; second_id uuid; begin
  select id into first_id from public.bureau_consultations where application_id = current_setting('qa.cap.app')::uuid and items = array['qa_a'];
  select id into second_id from public.bureau_consultations where application_id = current_setting('qa.cap.app')::uuid and items = array['qa_b'];
  perform public.finish_consultation(first_id, 'erro', null, 0, '{}', 'network_error');
  perform public.finish_consultation(second_id, 'erro', null, 0, '{}', 'saldo_insuficiente');
  spend := public.application_external_spend(current_setting('qa.cap.app')::uuid);
  if (spend ->> 'uncertain_cents')::bigint <> 600 or (spend ->> 'reserved_cents')::bigint <> 0 or (spend ->> 'confirmed_cents')::bigint <> 0 then raise exception 'uncertain spend wrong: %', spend; end if;
  if public.save_capacity_snapshot(current_setting('qa.cap.app')::uuid, 'p1', 'partial', '{}', 500000, 400000, 100000, 30000, '{}'::jsonb) <> 1 then raise exception 'first snapshot version'; end if;
  if public.save_capacity_snapshot(current_setting('qa.cap.app')::uuid, 'p1', 'partial', '{}', 500000, 400000, 100000, 30000, '{}'::jsonb) <> 1 then raise exception 'unchanged snapshot made a new version'; end if;
  if public.save_capacity_snapshot(current_setting('qa.cap.app')::uuid, 'p1', 'ready', '{}', 500000, 400000, 100000, 30000, '{}'::jsonb) <> 2 then raise exception 'changed snapshot kept the version'; end if;
end $$;
reset role;
