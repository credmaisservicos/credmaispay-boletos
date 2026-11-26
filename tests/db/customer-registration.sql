insert into public.stores (name, slug, billing_start_on) values
  ('Loja de cadastro A', 'qa-cadastro-a', current_date + 30),
  ('Loja de cadastro B', 'qa-cadastro-b', current_date + 30);

do $$
declare
  v_id uuid := gen_random_uuid();
  v_retry uuid := gen_random_uuid();
  v_email text := 'cadastro@example.invalid';
  v_code text := repeat('a', 64);
  v_token text := repeat('b', 64);
  v_result jsonb;
begin
  if has_function_privilege('anon', 'public.confirm_customer_registration(uuid,text,text)', 'execute') then
    raise exception 'anonymous callers can confirm registrations';
  end if;
  if public.start_customer_registration(v_id, 'qa-cadastro-a', v_email, 'Cliente QA', '11900000000', '00000000000191', v_code) <> 'send' then
    raise exception 'valid signup was rejected';
  end if;
  if exists (select from public.customer_registrations where email = v_email) then
    raise exception 'unverified signup exposed in CRM';
  end if;
  if public.confirm_customer_registration(v_id, repeat('c', 64), v_token) <> 'wrong_code' then
    raise exception 'invalid code accepted';
  end if;
  if public.confirm_customer_registration(v_id, v_code, v_token) <> 'ok' then
    raise exception 'valid code refused';
  end if;
  if public.confirm_customer_registration(v_id, v_code, repeat('d', 64)) <> 'expired' then
    raise exception 'code was reusable';
  end if;
  v_result := public.customer_registration_session(v_token);
  if v_result->>'slug' is distinct from 'qa-cadastro-a' or v_result->>'name' is distinct from 'Cliente QA' then
    raise exception 'registration session lost its unit';
  end if;
  if exists (select from public.customer_sessions where token_hash = v_token) then
    raise exception 'registration granted legacy purchase access';
  end if;
  if public.start_customer_registration(v_retry, 'qa-cadastro-b', v_email, null, null, null, v_code) <> 'ignored' then
    raise exception 'login for the wrong unit issued a code';
  end if;
  v_retry := gen_random_uuid();
  if public.start_customer_registration(v_retry, null, v_email, null, null, null, v_code) <> 'send'
    or public.confirm_customer_registration(v_retry, v_code, repeat('e', 64)) <> 'ok' then
    raise exception 'returning login by email failed';
  end if;
  v_retry := gen_random_uuid();
  if public.start_customer_registration(v_retry, 'qa-cadastro-a', v_email, 'Nome alternativo', '11922223333', null, v_code) <> 'send'
    or public.confirm_customer_registration(v_retry, v_code, repeat('f', 64)) <> 'ok' then
    raise exception 'duplicate signup was not handled as a login';
  end if;
  if not exists (select from public.customer_registrations where email = v_email and full_name = 'Cliente QA' and cnpj = '00000000000191') then
    raise exception 'duplicate signup modified the confirmed registration';
  end if;
  perform public.end_customer_registration(v_token);
  if public.customer_registration_session(v_token) is not null then
    raise exception 'sign-out left the registration session active';
  end if;
end $$;

insert into auth.users (id, email) values
  ('20000000-0000-4000-8000-000000000001', 'manager-cadastro-a@example.invalid'),
  ('20000000-0000-4000-8000-000000000002', 'manager-cadastro-b@example.invalid'),
  ('20000000-0000-4000-8000-000000000003', 'staff-cadastro-a@example.invalid');
insert into public.user_memberships (user_id, store_id, role, staff_profile, staff_permissions)
select '20000000-0000-4000-8000-000000000001'::uuid, id, 'store_admin', null, '{}'::jsonb from public.stores where slug = 'qa-cadastro-a' union all
select '20000000-0000-4000-8000-000000000002'::uuid, id, 'store_admin', null, '{}'::jsonb from public.stores where slug = 'qa-cadastro-b' union all
select '20000000-0000-4000-8000-000000000003'::uuid, id, 'store_staff', 'vendedor', '{"propostas_unidade":false}'::jsonb from public.stores where slug = 'qa-cadastro-a';

select set_config('request.headers', '{}', true);
set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
  if (select count(*) from public.customer_registrations) <> 1 then raise exception 'unit manager cannot see confirmed signup'; end if;
  perform set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);
  if exists (select from public.customer_registrations) then raise exception 'signup leaked into another store'; end if;
  perform set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}', true);
  if exists (select from public.customer_registrations) then raise exception 'limited staff can see shared unit contacts'; end if;
end $$;
reset role;

do $$
declare
  v_id uuid := gen_random_uuid();
  v_email text := 'cpf-cadastro@example.invalid';
  v_code text := repeat('5', 64);
begin
  if has_function_privilege('anon', 'public.start_customer_registration_with_document(uuid,text,text,text,text,text,text,text)', 'execute') then
    raise exception 'anonymous callers can start registrations directly';
  end if;
  if public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', v_email, 'Cliente CPF', '11900000000', null, v_code, '52998224724') <> 'invalid_cpf'
    or public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', v_email, 'Cliente CPF', '11900000000', null, v_code, null) <> 'invalid_document'
    or public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', v_email, 'Cliente CPF', '11900000000', '00000000000191', v_code, '52998224725') <> 'invalid_document' then
    raise exception 'signup accepted missing, invalid, or mixed documents';
  end if;
  if public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', v_email, 'Cliente CPF', '11900000000', null, v_code, '52998224725') <> 'send'
    or public.confirm_customer_registration(v_id, v_code, repeat('6', 64)) <> 'ok' then
    raise exception 'signup with valid CPF failed';
  end if;
  if not exists (select from public.customer_registrations where email = v_email and cpf = '52998224725' and cnpj is null) then
    raise exception 'individual registration did not save only CPF';
  end if;
  if exists (select from private.customer_registration_challenges where id = v_id and cpf is not null) then
    raise exception 'confirmed challenge retained CPF';
  end if;
  v_id := gen_random_uuid();
  if public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', v_email, 'Outro nome', '11900000000', null, v_code, '11144477735') <> 'send'
    or public.confirm_customer_registration(v_id, v_code, repeat('7', 64)) <> 'ok' then
    raise exception 'returning signup failed';
  end if;
  if (select cpf from public.customer_registrations where email = v_email) is distinct from '52998224725' then
    raise exception 'returning signup overwrote the previously confirmed CPF';
  end if;
  v_id := gen_random_uuid();
  if public.start_customer_registration_with_document(v_id, null, 'cadastro@example.invalid', null, null, null, v_code, null) <> 'send'
    or public.confirm_customer_registration(v_id, v_code, repeat('8', 64)) <> 'ok' then
    raise exception 'existing registrations without CPF could no longer sign in';
  end if;
  v_id := gen_random_uuid();
  if public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', 'empresa@example.invalid', 'Empresa QA Ltda', '11900000000', '12ABC34501DE36', v_code, null) <> 'invalid_cnpj'
    or public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', 'empresa@example.invalid', 'Empresa QA Ltda', '11900000000', '12ABC34501DE35', v_code, null) <> 'send'
    or public.confirm_customer_registration(v_id, v_code, repeat('1', 64)) <> 'ok' then
    raise exception 'alphanumeric CNPJ validation or confirmation failed';
  end if;
  if not exists (select from public.customer_registrations where email = 'empresa@example.invalid' and cpf is null and cnpj = '12ABC34501DE35') then
    raise exception 'company registration did not save only CNPJ';
  end if;
  v_id := gen_random_uuid();
  if public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', 'empresa@example.invalid', 'Nome alternativo', '11900000000', null, v_code, '11144477735') <> 'send'
    or public.confirm_customer_registration(v_id, v_code, repeat('9', 64)) <> 'ok' then
    raise exception 'company could not sign in again';
  end if;
  if (select cpf from public.customer_registrations where email = 'empresa@example.invalid') is not null then
    raise exception 'company registration received an individual document';
  end if;
  insert into public.customer_registrations (store_id, email, full_name, phone)
    select id, 'sem-cpf@example.invalid', 'Cliente sem CPF', '11900000000' from public.stores where slug = 'qa-cadastro-a';
  v_id := gen_random_uuid();
  if public.start_customer_registration_with_document(v_id, 'qa-cadastro-a', 'sem-cpf@example.invalid', 'Cliente sem CPF', '11900000000', null, v_code, '11144477735') <> 'send'
    or public.confirm_customer_registration(v_id, v_code, repeat('2', 64)) <> 'ok' then
    raise exception 'existing individual registration could not add CPF';
  end if;
  if (select cpf from public.customer_registrations where email = 'sem-cpf@example.invalid') is distinct from '11144477735' then
    raise exception 'existing individual registration did not save CPF';
  end if;
end $$;
