-- Run only in the isolated Supabase test database; run-sql-tests.sh rolls this fixture back.
select set_config('qa.field_ficha.agent', gen_random_uuid()::text, true);
select set_config('qa.field_ficha.other', gen_random_uuid()::text, true);
select set_config('qa.field_ficha.coordinator', gen_random_uuid()::text, true);
select set_config('qa.field_ficha.store', gen_random_uuid()::text, true);
select set_config('qa.field_ficha.slug', 'field-' || gen_random_uuid()::text, true);
select set_config('qa.field_ficha.hash', repeat('b', 64), true);
insert into auth.users(id, email) values
  (current_setting('qa.field_ficha.agent')::uuid, current_setting('qa.field_ficha.agent') || '@example.invalid'),
  (current_setting('qa.field_ficha.other')::uuid, current_setting('qa.field_ficha.other') || '@example.invalid'),
  (current_setting('qa.field_ficha.coordinator')::uuid, current_setting('qa.field_ficha.coordinator') || '@example.invalid');
insert into public.user_memberships(user_id, role) values
  (current_setting('qa.field_ficha.agent')::uuid, 'field_agent'),
  (current_setting('qa.field_ficha.other')::uuid, 'field_agent'),
  (current_setting('qa.field_ficha.coordinator')::uuid, 'field_agent');
insert into public.field_agents(user_id, kind, full_name)
values (current_setting('qa.field_ficha.coordinator')::uuid, 'coordinator', 'Coordinator Ficha QA');
insert into public.field_agents(user_id, kind, coordinator_id, full_name) values
  (current_setting('qa.field_ficha.agent')::uuid, 'seller', current_setting('qa.field_ficha.coordinator')::uuid, 'Seller Ficha QA'),
  (current_setting('qa.field_ficha.other')::uuid, 'seller', current_setting('qa.field_ficha.coordinator')::uuid, 'Other Ficha QA');
insert into public.stores(id, name, slug) values
  (current_setting('qa.field_ficha.store')::uuid, 'Field Ficha QA', current_setting('qa.field_ficha.slug'));

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.field_ficha.agent'),'aal','aal2')::text, true);
set local role authenticated;
do $$
declare
  first_result jsonb;
  retry_result jsonb;
  divergent_result jsonb;
  postal_result jsonb;
  postal_payload jsonb := jsonb_build_object('consent',true,'full_name','Cliente Campo QA','cpf','529.982.247-25','phone','11999999999');
begin
  postal_result := public.submit_field_pre_application(current_setting('qa.field_ficha.slug'),
    postal_payload || '{"postal_code":"12345"}', repeat('e',64));
  if postal_result->>'error' is distinct from 'invalid_postal_code' then raise exception 'field ficha accepted a partial postal code'; end if;
  postal_result := public.submit_field_pre_application(current_setting('qa.field_ficha.slug'),
    postal_payload || '{"postal_code":"01234-567"}', repeat('f',64));
  if postal_result->>'id' is null then raise exception 'field ficha refused a complete masked postal code'; end if;
  perform set_config('qa.field_ficha.postal_id',postal_result->>'id',true);
  first_result := public.submit_field_pre_application(current_setting('qa.field_ficha.slug'),
    jsonb_build_object('consent',true,'full_name','Cliente Campo QA','cpf','529.982.247-25','phone','11999999999'),
    current_setting('qa.field_ficha.hash'));
  retry_result := public.submit_field_pre_application(current_setting('qa.field_ficha.slug'),
    jsonb_build_object('consent',true,'full_name','Cliente Campo QA','cpf','529.982.247-25','phone','11999999999'),
    current_setting('qa.field_ficha.hash'));
  if first_result->>'id' is null or first_result->>'id' <> retry_result->>'id' then
    raise exception 'field ficha retry did not recover the same pre-application';
  end if;
  divergent_result := public.submit_field_pre_application(current_setting('qa.field_ficha.slug'),
    jsonb_build_object('consent',true,'full_name','Cliente Campo QA alterado','cpf','529.982.247-25','phone','11999999999'),
    current_setting('qa.field_ficha.hash'));
  if divergent_result->>'error' <> 'submission_conflict' then
    raise exception 'changed field payload reused an existing pre-application';
  end if;
  perform set_config('qa.field_ficha.id', first_result->>'id', true);
end $$;
reset role;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
update public.upload_sessions set submission_fingerprint = null where token_hash = current_setting('qa.field_ficha.hash');
reset role;
select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.field_ficha.agent'),'aal','aal2')::text, true);
set local role authenticated;
do $$ declare legacy_result jsonb; begin
  legacy_result := public.submit_field_pre_application(current_setting('qa.field_ficha.slug'),
    jsonb_build_object('consent',true,'full_name','Cliente Campo QA','cpf','529.982.247-25','phone','11999999999'),
    current_setting('qa.field_ficha.hash'));
  if legacy_result->>'id' <> current_setting('qa.field_ficha.id') then
    raise exception 'legacy field ficha retry did not recover the existing pre-application';
  end if;
end $$;
reset role;
do $$
begin
  if (select postal_code from public.pre_applications where id=current_setting('qa.field_ficha.postal_id')::uuid) is distinct from '01234567'
    or exists(select 1 from public.upload_sessions where token_hash=repeat('e',64))
    or (select count(*) from public.pre_applications where store_id=current_setting('qa.field_ficha.store')::uuid) <> 2 then
    raise exception 'field ficha did not normalize the CEP or persisted an invalid submission';
  end if;
  if (select count(*) from public.pre_applications pa join public.upload_sessions us on us.id=pa.upload_session_id
    where us.token_hash=current_setting('qa.field_ficha.hash')) <> 1 then
    raise exception 'field ficha retry created duplicate pre-applications';
  end if;
end $$;

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.field_ficha.other'),'aal','aal2')::text, true);
set local role authenticated;
do $$
declare conflict_result jsonb;
begin
  conflict_result := public.submit_field_pre_application(current_setting('qa.field_ficha.slug'),
    jsonb_build_object('consent',true,'full_name','Outro Cliente QA','cpf','529.982.247-25','phone','11999999999'),
    current_setting('qa.field_ficha.hash'));
  if conflict_result->>'error' <> 'submission_conflict' then raise exception 'another agent reused the upload token'; end if;
  if public.claim_field_ficha_confirmation(current_setting('qa.field_ficha.id')::uuid) then
    raise exception 'another agent claimed the confirmation';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.field_ficha.agent'),'aal','aal2')::text, true);
set local role authenticated;
do $$ begin
  if not public.claim_field_ficha_confirmation(current_setting('qa.field_ficha.id')::uuid) then
    raise exception 'the field agent could not reserve the first confirmation';
  end if;
  if public.claim_field_ficha_confirmation(current_setting('qa.field_ficha.id')::uuid) then
    raise exception 'the field confirmation was reserved again on retry';
  end if;
end $$;
reset role;
