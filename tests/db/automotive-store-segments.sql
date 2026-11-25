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
begin
  insert into auth.users(id, email) values (v_operator, v_operator || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_operator, 'operator', 'admin');

  foreach v_segment in array array['oficina', 'pneus'] loop
    v_token := replace(gen_random_uuid()::text, '-', '');
    v_cpf := case v_segment when 'oficina' then '52998224725' else '11144477735' end;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_operator, 'role', 'authenticated')::text, true);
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
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_operator, 'role', 'authenticated')::text, true);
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
end $$;
