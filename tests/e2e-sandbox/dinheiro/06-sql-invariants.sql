-- Suíte 06 — Invariantes SQL transacionais (Dinheiro e Cobrança)
-- Executa integralmente dentro de BEGIN ... ROLLBACK no Postgres do sandbox (zero efeito colateral).
--
-- Validações cobertas:
-- 1. Juros e multa em centavos com fim de semana + feriado (`private.late_charges_cents`).
-- 2. Dupla aprovação (`dual_approval_limit_cents`): antecipação e mensalidade manual exigindo 2º operador distinto
--    (`awaiting_second`, `own_request`, `changed` ao alterar destino, e `approved` com 2º ator).
-- 3. Bloqueio da loja por setup vencido (`store_billing_block`) e desbloqueio após pagamento.
-- 4. Isolamento RLS multi-loja (`private.current_store_id()`): loja A não lê parcelas, repasses nem mensalidades da loja B.
-- 5. Fechamento do mês (`monthly_closing` / `monthly_closing_by_store`): soma exata em centavos de parcela, encargos,
--    entrada, mensalidade e repasse, sem drift de arredondamento.

begin;

do $$
declare
  v_store_a uuid := gen_random_uuid();
  v_store_b uuid := gen_random_uuid();
  v_owner_a uuid := gen_random_uuid();
  v_owner_b uuid := gen_random_uuid();
  v_op1 uuid := gen_random_uuid();
  v_op2 uuid := gen_random_uuid();
  v_cust_a uuid := gen_random_uuid();
  v_cust_b uuid := gen_random_uuid();
  v_app_a uuid := gen_random_uuid();
  v_app_b uuid := gen_random_uuid();
  v_sale_a uuid := gen_random_uuid();
  v_sale_b uuid := gen_random_uuid();
  v_inst_a uuid := gen_random_uuid();
  v_inst_b uuid := gen_random_uuid();
  v_payout_a uuid;
  v_fee_setup uuid;
  v_fee_monthly uuid;
  v_claims_base jsonb := jsonb_build_object(
    'role', 'authenticated',
    'aal', 'aal2',
    'amr', jsonb_build_array(jsonb_build_object('method', 'mfa/totp', 'timestamp', floor(extract(epoch from now()))))
  );
  v_res text;
  v_blocked boolean;
  v_count int;
  v_close_before jsonb;
  v_close_after jsonb;
  v_store_row record;
begin
  -- ==================== 1. JUROS E MULTA COM DIA ÚTIL E FERIADO ====================
  update public.platform_settings set late_fee_bps = 200, late_interest_monthly_bps = 100 where singleton;
  insert into public.holidays(day, name) values
    (date '2026-12-07', 'Feriado sintético QA'),
    (date '2026-12-25', 'Natal QA')
  on conflict (day) do nothing;

  -- Sábado 2026-12-05 -> domingo 06 -> feriado 07 -> próximo dia útil 2026-12-08 (sem multa em 08/12)
  if private.late_charges_cents(100000, date '2026-12-05', date '2026-12-08') is distinct from 0 then
    raise exception '[06.01 FAIL] multa cobrada antes do primeiro dia útil';
  end if;
  -- 1 dia após vencimento efetivo (09/12): 2% de 100000 = 2000 + round(100000*100*1/300000) = 33 => 2033
  if private.late_charges_cents(100000, date '2026-12-05', date '2026-12-09') is distinct from 2033 then
    raise exception '[06.01 FAIL] juros/multa de 1 dia útil esperado=2033 obtido=%',
      private.late_charges_cents(100000, date '2026-12-05', date '2026-12-09');
  end if;
  -- Natal sexta 25/12 -> sábado 26 -> domingo 27 -> segunda 28/12 sem multa
  if private.late_charges_cents(100000, date '2026-12-25', date '2026-12-28') is distinct from 0 then
    raise exception '[06.01 FAIL] feriado seguido de fim de semana cobrou multa indevida';
  end if;
  raise notice '[PASS] 06.01 Juros e multa em centavos com fim de semana e feriado exatos (0c e 2033c)';

  -- ==================== SETUP ISOLADO DE DUAS LOJAS ====================
  insert into auth.users(id, email) values
    (v_owner_a, v_owner_a || '@example.invalid'),
    (v_owner_b, v_owner_b || '@example.invalid'),
    (v_op1, v_op1 || '@example.invalid'),
    (v_op2, v_op2 || '@example.invalid');

  insert into public.stores(id, name, slug, payout_method, payout_destination, payout_pix_key_type) values
    (v_store_a, 'Loja SQL A', 'e2e-sql-a-' || v_store_a, 'pix', '11999991111', 'PHONE'),
    (v_store_b, 'Loja SQL B', 'e2e-sql-b-' || v_store_b, 'pix', '11999992222', 'PHONE');

  insert into public.user_memberships(user_id, store_id, role, active) values
    (v_owner_a, v_store_a, 'store_admin', true),
    (v_owner_b, v_store_b, 'store_admin', true);
  insert into public.user_memberships(user_id, role, operator_role, active) values
    (v_op1, 'operator', 'admin', true),
    (v_op2, 'operator', 'finance', true);

  insert into auth.mfa_factors(id, user_id, status, factor_type, created_at, updated_at) values
    (gen_random_uuid(), v_op1, 'verified', 'totp', now(), now()),
    (gen_random_uuid(), v_op2, 'verified', 'totp', now(), now()),
    (gen_random_uuid(), v_owner_a, 'verified', 'totp', now(), now()),
    (gen_random_uuid(), v_owner_b, 'verified', 'totp', now(), now());

  insert into public.customers(id, store_id, full_name, cpf, phone, email, created_by) values
    (v_cust_a, v_store_a, 'Cliente SQL A', '19100000146', '11988881111', 'a@example.invalid', v_owner_a),
    (v_cust_b, v_store_b, 'Cliente SQL B', '52998224725', '11988882222', 'b@example.invalid', v_owner_b);

  insert into public.applications(id, request_key, store_id, customer_id, proposed_sale_amount_cents, proposed_entry_cents,
    proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at) values
    (v_app_a, gen_random_uuid(), v_store_a, v_cust_a, 100000, 0, 1, 100000, current_date + 30, v_owner_a, now()),
    (v_app_b, gen_random_uuid(), v_store_b, v_cust_b, 80000, 0, 1, 80000, current_date + 30, v_owner_b, now());

  insert into public.sales(id, store_id, application_id, sale_amount_cents, entry_cents, installment_count,
    installment_cents, total_installments_cents, payout_model, created_by) values
    (v_sale_a, v_store_a, v_app_a, 100000, 0, 1, 100000, 100000, 'advance', v_owner_a),
    (v_sale_b, v_store_b, v_app_b, 80000, 0, 1, 80000, 80000, 'advance', v_owner_b);

  insert into public.installments(id, store_id, sale_id, installment_number, due_on, amount_cents) values
    (v_inst_a, v_store_a, v_sale_a, 1, current_date + 30, 100000),
    (v_inst_b, v_store_b, v_sale_b, 1, current_date + 30, 80000);

  if not exists(select 1 from public.sale_contracts where sale_id = v_sale_a) then
    insert into public.sale_contracts(sale_id, store_id, template_version, body, body_sha256, status)
    values
      (v_sale_a, v_store_a, 1, 'Contrato SQL QA A', repeat('b', 64), 'pending'),
      (v_sale_b, v_store_b, 1, 'Contrato SQL QA B', repeat('c', 64), 'pending');
  end if;

  update public.sale_contracts set
    status = 'accepted', accepted_at = now(), accepted_name = 'Cliente SQL',
    accepted_ip = '192.0.2.10', accepted_user_agent = 'SQL QA', accepted_sha256 = body_sha256,
    accepted_pdf_sha256 = repeat('a', 64), accepted_pdf_path = sale_id::text || '/' || gen_random_uuid()::text || '.pdf',
    accepted_channel = 'customer_session'
  where sale_id in (v_sale_a, v_sale_b) and status = 'pending';

  select id into v_payout_a from public.store_payouts where sale_id = v_sale_a and source = 'advance' limit 1;
  if v_payout_a is null then
    raise exception '[06.02 FAIL] antecipação não foi criada após aceite do contrato';
  end if;

  -- ==================== 2. DUPLA APROVAÇÃO DE ANTECIPAÇÃO ====================
  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_op1))::text, true);
  execute 'set local role authenticated';
  perform public.set_dual_approval_limit(50000);
  v_res := public.approve_store_advance(v_payout_a);
  if v_res is distinct from 'awaiting_second' then
    raise exception '[06.02 FAIL] esperado awaiting_second, obtido=%', v_res;
  end if;
  v_res := public.approve_store_advance(v_payout_a);
  if v_res is distinct from 'own_request' then
    raise exception '[06.02 FAIL] mesmo ator não recebeu own_request, obtido=%', v_res;
  end if;
  execute 'reset role';

  -- Alteração do destino Pix invalida 1º aval
  update public.stores set payout_destination = '11999993333' where id = v_store_a;
  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_op2))::text, true);
  execute 'set local role authenticated';
  v_res := public.approve_store_advance(v_payout_a);
  if v_res is distinct from 'changed' then
    raise exception '[06.02 FAIL] alteração de destino não invalidou 1º aval, obtido=%', v_res;
  end if;
  -- Nova solicitação por op2 + confirmação por op1
  v_res := public.approve_store_advance(v_payout_a);
  if v_res is distinct from 'awaiting_second' then
    raise exception '[06.02 FAIL] novo pedido de op2 esperado awaiting_second, obtido=%', v_res;
  end if;
  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_op1))::text, true);
  v_res := public.approve_store_advance(v_payout_a);
  if v_res is distinct from 'approved' then
    raise exception '[06.02 FAIL] 2º aval por op1 esperado approved, obtido=%', v_res;
  end if;
  execute 'reset role';

  if not exists(select 1 from public.store_payouts where id = v_payout_a and status = 'pending') then
    raise exception '[06.02 FAIL] repasse após 2º aval não ficou em pending';
  end if;
  raise notice '[PASS] 06.02 Dupla aprovação de antecipação (awaiting_second -> own_request -> changed -> approved)';

  -- ==================== 3. BLOQUEIO POR SETUP VENCIDO ====================
  insert into public.store_fees(store_id, kind, reference_month, amount_cents, due_on, status, created_at)
  values (v_store_a, 'setup', date_trunc('month', current_date)::date, 29900, current_date - 30, 'open', now() - interval '30 days')
  returning id into v_fee_setup;

  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_owner_a))::text, true);
  perform set_config('request.headers', jsonb_build_object('x-active-store', v_store_a)::text, true);
  execute 'set local role authenticated';
  v_blocked := public.store_billing_block(null);
  execute 'reset role';
  if v_blocked is distinct from true then
    raise exception '[06.03 FAIL] loja com setup vencido há 30 dias não foi bloqueada (store_billing_block=%)', v_blocked;
  end if;

  update public.store_fees set status = 'paid', paid_at = now(), paid_method = 'manual' where id = v_fee_setup;
  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_owner_a))::text, true);
  perform set_config('request.headers', jsonb_build_object('x-active-store', v_store_a)::text, true);
  execute 'set local role authenticated';
  v_blocked := public.store_billing_block(null);
  execute 'reset role';
  if v_blocked is distinct from false then
    raise exception '[06.03 FAIL] loja após quitação do setup continuou bloqueada';
  end if;
  raise notice '[PASS] 06.03 Bloqueio por setup vencido e desbloqueio imediato após quitação';

  -- ==================== 4. ISOLAMENTO RLS MULTI-LOJA ====================
  insert into public.store_fees(store_id, kind, reference_month, amount_cents, due_on, status)
  values (v_store_b, 'monthly', date_trunc('month', current_date)::date, 12900, current_date + 10, 'open')
  returning id into v_fee_monthly;

  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_owner_a))::text, true);
  perform set_config('request.headers', jsonb_build_object('x-active-store', v_store_a)::text, true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.installments where store_id = v_store_b;
  if v_count <> 0 then raise exception '[06.04 FAIL] loja A leu % parcelas da loja B', v_count; end if;
  select count(*) into v_count from public.store_payouts where store_id = v_store_b;
  if v_count <> 0 then raise exception '[06.04 FAIL] loja A leu % repasses da loja B', v_count; end if;
  select count(*) into v_count from public.store_fees where store_id = v_store_b;
  if v_count <> 0 then raise exception '[06.04 FAIL] loja A leu % mensalidades da loja B', v_count; end if;
  execute 'reset role';
  raise notice '[PASS] 06.04 Isolamento RLS multi-loja verificado para installments, store_payouts e store_fees';

  -- ==================== 5. FECHAMENTO DO MÊS EM CENTAVOS ====================
  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_op1))::text, true);
  execute 'set local role authenticated';
  v_close_before := public.monthly_closing(date_trunc('month', current_date)::date);
  execute 'reset role';

  -- Marca parcela de Loja A paga hoje com 2033c de encargos (total 102033c)
  update public.installments
  set status = 'paid', paid_at = now(), paid_method = 'manual', paid_amount_cents = 102033, late_charges_cents = 2033
  where id = v_inst_a;

  perform set_config('request.jwt.claims', (v_claims_base || jsonb_build_object('sub', v_op1))::text, true);
  execute 'set local role authenticated';
  v_close_after := public.monthly_closing(date_trunc('month', current_date)::date);
  select * into v_store_row from public.monthly_closing_by_store(date_trunc('month', current_date)::date) where store_id = v_store_a;
  execute 'reset role';

  if (v_close_after->>'installments_cents')::bigint - (v_close_before->>'installments_cents')::bigint <> 102033 then
    raise exception '[06.05 FAIL] delta installments_cents esperado=102033 obtido=%',
      (v_close_after->>'installments_cents')::bigint - (v_close_before->>'installments_cents')::bigint;
  end if;
  if (v_close_after->>'late_charges_cents')::bigint - (v_close_before->>'late_charges_cents')::bigint <> 2033 then
    raise exception '[06.05 FAIL] delta late_charges_cents esperado=2033 obtido=%',
      (v_close_after->>'late_charges_cents')::bigint - (v_close_before->>'late_charges_cents')::bigint;
  end if;
  if v_store_row.received_cents <> 102033 or v_store_row.fees_cents <> 29900
     or v_store_row.result_cents <> (v_store_row.received_cents - v_store_row.payouts_cents + v_store_row.fees_cents) then
    raise exception '[06.05 FAIL] monthly_closing_by_store divergente: received=%, payouts=%, fees=%, result=%',
      v_store_row.received_cents, v_store_row.payouts_cents, v_store_row.fees_cents, v_store_row.result_cents;
  end if;
  raise notice '[PASS] 06.05 Fechamento do mês bate ao centavo (received=102033, late=2033, fees=29900, result=%)', v_store_row.result_cents;
end $$;

rollback;
