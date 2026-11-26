-- Exercise both targeted invites, the public signup, operator approval and catalog constraints.
do $$
declare
  v_operator uuid := gen_random_uuid();
  v_segment text;
  v_token text;
  v_invite uuid;
  v_request uuid;
  v_store uuid;
  v_cpf text;
  v_customer uuid;
  v_application uuid;
  v_sale uuid;
  v_advance uuid;
begin
  insert into auth.users(id, email) values (v_operator, v_operator || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_operator, 'operator', 'admin');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values (gen_random_uuid(),v_operator,'verified','totp',now(),now());

  foreach v_segment in array array['oficina', 'pneus'] loop
    v_token := replace(gen_random_uuid()::text, '-', '');
    v_cpf := case v_segment when 'oficina' then '52998224725' else '11144477735' end;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_operator, 'role', 'authenticated','aal','aal2')::text, true);
    set local role authenticated;
    v_invite := public.create_targeted_store_signup_invite(
      encode(extensions.digest(v_token, 'sha256'), 'hex'), v_segment, 7, null, v_segment, null, null, null, null, null
    );

    reset role;
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    if public.store_signup_invite_status(v_token)->>'segment' is distinct from v_segment then
      raise exception 'wrong public segment for %', v_segment;
    end if;
    v_request := public.submit_store_signup(v_token, jsonb_build_object(
      'name', 'Loja QA ' || v_segment, 'person_type', 'pf', 'owner_cpf', v_cpf,
      'legal_name', 'Titular QA', 'segment', 'outro', 'segment_other', 'Valor forjado',
      'responsible_name', 'Responsável QA', 'responsible_phone', '11999990000', 'responsible_email', v_segment || '@example.invalid',
      'phone', '1133330000', 'email', v_segment || '@example.invalid', 'postal_code', '01001000',
      'address_line', 'Rua QA', 'address_number', '1', 'neighborhood', 'Centro', 'city', 'São Paulo', 'state', 'SP'
    ));

    reset role;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_operator, 'role', 'authenticated','aal','aal2')::text, true);
    set local role authenticated;
    v_store := public.approve_store_signup(v_request, v_segment || '-qa-' || v_operator);
    reset role;
    if not exists (
      select 1 from public.store_signup_invites i join public.stores s on s.id = v_store
      where i.id = v_invite and i.segment = v_segment and s.segment = v_segment and s.segment_other is null
        and i.commission_rate_bps is null and i.monthly_fee_cents is null and i.setup_fee_cents is null
    ) then raise exception 'segment or standard pricing was changed for %', v_segment; end if;
    insert into public.store_products (store_id, name, price_cents, entry_cents, installment_count, payment_frequency, created_by, kind, niche, track_stock)
    values (v_store, 'Item QA ' || v_segment, 10000, 0, 1, 'monthly', v_operator,
      case v_segment when 'oficina' then 'service' else 'product' end, v_segment, false);
  end loop;

  -- The tire store uses the same advance rule, even while the applicant model is CPF-only.
  if not exists (select 1 from public.stores where id = v_store and segment = 'pneus') then
    raise exception 'tire-store fixture missing';
  end if;
  insert into public.customers (store_id, full_name, cpf, phone, email, created_by)
  values (v_store, 'Comprador QA', '19100000146', '', '', v_operator) returning id into v_customer;
  insert into public.applications (
    store_id, customer_id, request_key, created_by, consent_at,
    proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_first_due_on
  ) values (v_store, v_customer, gen_random_uuid(), v_operator, now(), 100000, 20000, 2, 40000, current_date + 30)
  returning id into v_application;
  insert into public.sales (
    store_id, application_id, created_by, sale_amount_cents, entry_cents, installment_count,
    installment_cents, total_installments_cents, commission_rate_bps, commission_cents
  ) values (v_store, v_application, v_operator, 100000, 20000, 2, 40000, 80000, 500, 5000)
  returning id into v_sale;
  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  values (v_store, v_sale, 1, current_date + 30, 40000), (v_store, v_sale, 2, current_date + 60, 40000);
  set constraints all immediate;
  if exists (select 1 from public.store_payouts where sale_id = v_sale) then
    raise exception 'tire sale generated a payout before acceptance';
  end if;

  update public.sale_contracts set status = 'accepted', accepted_at = now(), accepted_name = 'Comprador QA',
    accepted_sha256 = body_sha256 where sale_id = v_sale;
  if not found then raise exception 'tire sale did not create a contract'; end if;
  if exists (select 1 from public.store_payouts where sale_id = v_sale) then
    raise exception 'tire sale generated a payout before payment of the required entry';
  end if;

  update public.sales set entry_status = 'paid', entry_paid_at = now() where id = v_sale;
  perform private.create_sale_advance(v_sale);
  if (select count(*) from public.store_payouts where sale_id = v_sale) <> 1 then
    raise exception 'tire sale must generate exactly one advance';
  end if;
  select id into v_advance from public.store_payouts where sale_id = v_sale and store_id = v_store and source = 'advance'
    and status = 'awaiting_approval' and amount_cents = 95000 and gross_cents = 100000 and commission_cents = 5000;
  if not found then raise exception 'tire-store advance amount or initial state was incorrect'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_operator,'role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
  set local role authenticated;
  perform public.approve_store_advance(v_advance);
  reset role;
  if not exists (select 1 from public.store_payouts where id = v_advance and status = 'pending' and approved_by = v_operator) then
    raise exception 'finance did not release the tire-store advance';
  end if;
end $$;
