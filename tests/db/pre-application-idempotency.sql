-- Run only in the isolated Supabase test database; run-sql-tests.sh rolls this fixture back.
select set_config('qa.ficha.store', gen_random_uuid()::text, true);
select set_config('qa.ficha.slug', 'ficha-'||gen_random_uuid()::text, true);
select set_config('qa.ficha.token_hash', repeat('a', 64), true);
insert into public.stores(id,name,slug) values (current_setting('qa.ficha.store')::uuid,'Ficha QA',current_setting('qa.ficha.slug'));

select set_config('request.jwt.claims', jsonb_build_object('role','service_role')::text, true);
set local role service_role;
do $$
declare
  v_first jsonb;
  v_retry jsonb;
  v_divergent jsonb;
  v_expired jsonb;
  v_id uuid;
  v_postal_payload jsonb := jsonb_build_object('full_name','Cliente QA','cpf','52998224725','phone','11988887777');
  v_postal_result jsonb;
begin
  v_postal_result := public.submit_pre_application(current_setting('qa.ficha.slug'),
    v_postal_payload || '{"postal_code":"12345"}', repeat('d',64));
  if v_postal_result->>'error' is distinct from 'invalid_postal_code' then raise exception 'public ficha accepted a partial postal code'; end if;
  if exists(select 1 from public.upload_sessions where token_hash=repeat('d',64))
    or exists(select 1 from public.pre_applications where store_id=current_setting('qa.ficha.store')::uuid) then
    raise exception 'invalid public postal code persisted a ficha or session';
  end if;
  v_postal_result := public.submit_pre_application(current_setting('qa.ficha.slug'),
    v_postal_payload || '{"postal_code":"01234-567"}', repeat('d',64));
  if (select postal_code from public.pre_applications where id=(v_postal_result->>'id')::uuid) is distinct from '01234567' then
    raise exception 'public ficha failed to normalize a corrected postal code with a leading zero';
  end if;
  v_first := public.submit_pre_application(current_setting('qa.ficha.slug'),
    jsonb_build_object('full_name','Cliente QA','cpf','52998224725','phone','11988887777'),
    current_setting('qa.ficha.token_hash'));
  v_retry := public.submit_pre_application(current_setting('qa.ficha.slug'),
    jsonb_build_object('full_name','Cliente QA','cpf','52998224725','phone','11988887777'),
    current_setting('qa.ficha.token_hash'));
  if v_first->>'id' is null or v_first->>'id' <> v_retry->>'id' then raise exception 'retry did not recover same pre-application'; end if;
  v_id := (v_first->>'id')::uuid;
  if (select count(*) from public.pre_applications where id = v_id) <> 1 then raise exception 'retry created duplicate pre-application'; end if;
  v_divergent := public.submit_pre_application(current_setting('qa.ficha.slug'),
    jsonb_build_object('full_name','Cliente QA alterado','cpf','52998224725','phone','11988887777'),
    current_setting('qa.ficha.token_hash'));
  if v_divergent->>'error' <> 'submission_conflict' then raise exception 'changed public payload reused an existing pre-application'; end if;
  if (select count(*) from public.pre_applications where id = v_id) <> 1 then raise exception 'changed retry created a duplicate pre-application'; end if;
  -- Simulate a historical ficha accepted with an incomplete value and the corresponding payload fingerprint.
  update public.pre_applications set postal_code='12345' where id=v_id;
  v_postal_payload := v_postal_payload || '{"postal_code":"12345"}';
  update public.upload_sessions
    set submission_fingerprint=encode(extensions.digest(convert_to(v_postal_payload::text,'UTF8'),'sha256'),'hex')
    where token_hash=current_setting('qa.ficha.token_hash');
  v_retry := public.submit_pre_application(current_setting('qa.ficha.slug'), v_postal_payload, current_setting('qa.ficha.token_hash'));
  if v_retry->>'id' is distinct from v_id::text then raise exception 'valid historical token did not recover a ficha with an old postal code'; end if;
  update public.upload_sessions set submission_fingerprint = null where token_hash = current_setting('qa.ficha.token_hash');
  v_retry := public.submit_pre_application(current_setting('qa.ficha.slug'),
    jsonb_build_object('full_name','Cliente QA','cpf','52998224725','phone','11988887777'),
    current_setting('qa.ficha.token_hash'));
  if v_retry->>'id' <> v_id::text then raise exception 'legacy public retry did not recover the existing pre-application'; end if;
  update public.upload_sessions set expires_at = now() - interval '1 minute'
    where token_hash = current_setting('qa.ficha.token_hash');
  v_expired := public.submit_pre_application(current_setting('qa.ficha.slug'),
    jsonb_build_object('full_name','Cliente QA','cpf','52998224725','phone','11988887777'),
    current_setting('qa.ficha.token_hash'));
  if v_expired->>'error' <> 'submission_expired' then raise exception 'expired submission token was unexpectedly reused'; end if;
end;
$$;
reset role;
