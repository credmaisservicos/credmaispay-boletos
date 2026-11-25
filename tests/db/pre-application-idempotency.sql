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
begin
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
