-- requires: store-delivery-isolation.sql

do $$
declare
  v_customer uuid:=current_setting('qa.delivery.customer_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.customer_b')::uuid;
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_store_b uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_operator uuid:=gen_random_uuid(); v_registration uuid; v_cpf text; v_legacy text; v_data jsonb; v_token text:=repeat('U',43);
begin
  select cpf into v_cpf from public.customers where id=v_customer;
  v_legacy:='sem-email+'||v_cpf||'@cliente.invalid';
  update public.customers set phone='11990000000',email=v_legacy where id=v_customer;
  update public.customers set phone='11990000001',email='cliente-b@example.test' where id=v_other;
  insert into public.customer_sessions(cpf,token_hash) values(v_cpf,encode(extensions.digest(v_token,'sha256'),'hex'));
  insert into auth.users(id,email) values(v_operator,v_operator||'@example.test');
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','admin');
  if not private.is_legacy_customer_import_email(v_cpf,v_legacy)
    or private.is_legacy_customer_import_email(v_cpf,'sem-email+00000000000@cliente.invalid')
    or private.is_legacy_customer_import_email(v_cpf,upper(v_legacy))
    or private.is_legacy_customer_import_email(v_cpf,v_legacy||' ')
    or (select email from public.customers where id=v_customer) is distinct from v_legacy then
    raise exception 'legacy cleanup matches beyond the exact same-row generated address or ran automatically';
  end if;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if not exists(select 1 from public.customer_login_contacts(v_cpf) where phone='11990000000' and email is null)
    or not exists(select 1 from public.customer_login_contacts('19100000272') where email='cliente-b@example.test') then
    raise exception 'OTP lookup lost WhatsApp/valid email or exposed a generated email';
  end if;
  if (public.start_customer_contact_change(gen_random_uuid(),v_token,null,'email','novo@example.test',repeat('a',64),repeat('b',64),null)->>'status')
    is distinct from 'recovery_required'
    or (public.start_customer_contact_change(gen_random_uuid(),v_token,null,'email',v_legacy,repeat('a',64),repeat('b',64),null)->>'status')
    is distinct from 'invalid' then
    raise exception 'contact verification reserved an unreachable old or new email';
  end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.delivery.user_a'),'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  v_data:=jsonb_build_object('full_name','Atualizado sem e-mail QA','cpf',v_cpf,'phone','11990000000','email',null,'city','Cidade QA');
  begin
    perform public.save_customer_registration(null,v_store,v_data||'{"cpf":"52998224725"}');
    raise exception 'manual registration email requirement changed';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_customer_registration(null,v_store,v_data||'{"cpf":"11111111111","email":"cadastro@example.test"}');
    raise exception 'registration accepted a CPF with invalid check digits';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_customer_registration(null,v_store,v_data||'{"cpf":"52998224725","email":"sem-email+52998224725@cliente.invalid"}');
    raise exception 'registration accepted an obsolete importer-only email';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_customer_registration(null,v_store,v_data||'{"cpf":"52998224725","full_name":"Titular anonimizado","email":"cadastro@example.test"}');
    raise exception 'registration accepted the anonymization marker';
  exception when invalid_parameter_value then null;
  end;
  v_registration:=public.save_customer_registration(null,v_store,v_data||'{"cpf":"52998224725","email":"cadastro@example.test"}');
  if v_registration is null then
    raise exception 'registration rejected a valid new customer';
  end if;
  begin
    perform public.save_customer_registration(v_customer,v_store,v_data||'{"email":"outro@example.test"}');
    raise exception 'registered access acquired a new destination without verification';
  exception when sqlstate '55000' then null;
  end;
  if public.save_customer_registration(v_customer,v_store,v_data) is distinct from v_customer then
    raise exception 'locked historic placeholder prevented non-contact edits';
  end if;
  if not exists(select 1 from public.customers where id=v_customer and email is null and city='Cidade QA' and phone='11990000000') then
    raise exception 'explicit edit manufactured email or changed verified destinations';
  end if;
  reset role;

  set local role authenticated;
  begin
    perform public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"endereco-invalido"}');
    raise exception 'manual edit accepted a malformed new address';
  exception when sqlstate 'P04A2' then null;
  end;
  begin
    perform public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"sem-email+52998224725@cliente.invalid"}');
    raise exception 'manual edit accepted a new importer placeholder';
  exception when sqlstate 'P04A2' then null;
  end;
  reset role;
  if (select email from public.customers where id=v_registration) is distinct from 'cadastro@example.test' then
    raise exception 'rejected edits changed the original email';
  end if;
  update public.customers set email='sem-email+52998224725@cliente.invalid' where id=v_registration;
  set local role authenticated;
  if public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"sem-email+52998224725@cliente.invalid"}') is distinct from v_registration then
    raise exception 'an unchanged older placeholder blocked unrelated edits';
  end if;
  if public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"cadastro@example.test"}') is distinct from v_registration then
    raise exception 'manual edit blocked correction to a usable email';
  end if;
  reset role;
  update public.customers set email='x' where id=v_registration;
  set local role authenticated;
  if public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"x","keep_existing_email":true}') is distinct from v_registration then
    raise exception 'an unchanged malformed historical email blocked unrelated edits';
  end if;
  reset role;
  update public.customers set email='cadastro@example.test' where id=v_registration;
  if private.usable_customer_email('a..b@example.test') is null then
    raise exception 'stale email test needs a value accepted by the SQL validator';
  end if;
  set local role authenticated;
  begin
    perform public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"a..b@example.test","keep_existing_email":true}');
    raise exception 'a stale historical value overwrote the current email';
  exception when sqlstate 'P04A2' then null;
  end;
  reset role;

  update public.customers set full_name='Titular anonimizado' where id=v_registration;
  set local role authenticated;
  if public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"cadastro@example.test"}') is distinct from v_registration then
    raise exception 'registration could not correct the historical reserved name with contact intact';
  end if;
  reset role;
  if not exists(select 1 from public.customers where id=v_registration and full_name=v_data->>'full_name' and phone='11990000000') then
    raise exception 'legacy name correction did not preserve the contact';
  end if;
  update public.customers set full_name='Titular anonimizado',phone='',email='' where id=v_registration;
  set local role authenticated;
  begin
    perform public.save_customer_registration(v_registration,v_store,v_data||'{"cpf":"52998224725","email":"cadastro@example.test"}');
    raise exception 'registration reopened anonymized data';
  exception when sqlstate 'P04A1' then null;
  end;
  reset role;
  if not exists(select 1 from public.customers where id=v_registration and full_name='Titular anonimizado' and phone='' and email='') then
    raise exception 'anonymized record changed';
  end if;

  insert into public.customers(store_id,created_by,full_name,cpf,phone,email)
    values(v_store_b,current_setting('qa.delivery.user_b')::uuid,'Cadastro transferível QA',v_cpf,'11990000000',null);
  begin
    update public.customers set email='forjado@example.test' where id=v_customer;
    raise exception 'nullable email bypassed the direct contact guard';
  exception when sqlstate '55001' then null;
  end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_operator,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  if not exists(select 1 from public.operator_invalid_contacts() where customer_id=v_customer and email is null and problems=array['email'])
    or exists(select 1 from public.operator_invalid_contacts() where customer_id=v_other) then
    raise exception 'operator report mishandles missing or valid email';
  end if;
  if has_function_privilege('authenticated','public.customer_login_contacts(text)','EXECUTE')
    or has_function_privilege('anon','public.customer_login_contacts(text)','EXECUTE') then
    raise exception 'login recipient lookup lost its service role restriction';
  end if;
  reset role;
end;
$$;
