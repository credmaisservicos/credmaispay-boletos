-- Run after all migrations in the isolated SQL test database; the runner rolls this fixture back.
select set_config('qa.orphan.store', gen_random_uuid()::text, true);
select set_config('qa.orphan.session_valid', gen_random_uuid()::text, true);
select set_config('qa.orphan.session_expired', gen_random_uuid()::text, true);
select set_config('qa.orphan.path_valid', gen_random_uuid()::text || '/valid-session.pdf', true);
select set_config('qa.orphan.path_expired', gen_random_uuid()::text || '/expired-session.pdf', true);
select set_config('qa.orphan.path_untracked', gen_random_uuid()::text || '/untracked.pdf', true);

insert into public.stores(id, name, slug)
values (current_setting('qa.orphan.store')::uuid, 'Orphan upload QA', 'orphan-' || current_setting('qa.orphan.store'));

insert into public.upload_sessions(id, store_id, token_hash, expires_at) values
  (current_setting('qa.orphan.session_valid')::uuid, current_setting('qa.orphan.store')::uuid, repeat('a', 64), now() + interval '1 hour'),
  (current_setting('qa.orphan.session_expired')::uuid, current_setting('qa.orphan.store')::uuid, repeat('b', 64), now() - interval '1 hour');

insert into public.upload_session_files(session_id, store_id, slot, object_path, mime_type, file_size_bytes) values
  (current_setting('qa.orphan.session_valid')::uuid, current_setting('qa.orphan.store')::uuid, 'identity', current_setting('qa.orphan.path_valid'), 'application/pdf', 100),
  (current_setting('qa.orphan.session_expired')::uuid, current_setting('qa.orphan.store')::uuid, 'identity', current_setting('qa.orphan.path_expired'), 'application/pdf', 100);

insert into storage.objects(bucket_id, name, created_at) values
  ('application-documents', current_setting('qa.orphan.path_valid'), now() - interval '2 days'),
  ('application-documents', current_setting('qa.orphan.path_expired'), now() - interval '2 days'),
  ('application-documents', current_setting('qa.orphan.path_untracked'), now() - interval '2 days');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$
declare
  v_valid text := current_setting('qa.orphan.path_valid');
  v_expired text := current_setting('qa.orphan.path_expired');
  v_untracked text := current_setting('qa.orphan.path_untracked');
begin
  if exists(select 1 from public.orphan_document_objects(100) where object_name = v_valid) then
    raise exception 'an unexpired upload-session object was classified as orphaned';
  end if;
  if not exists(select 1 from public.orphan_document_objects(100) where object_name = v_expired) then
    raise exception 'an expired upload-session object should be eligible for cleanup';
  end if;
  if not exists(select 1 from public.orphan_document_objects(100) where object_name = v_untracked) then
    raise exception 'an untracked upload should be eligible for cleanup';
  end if;
end $$;
reset role;

-- An online form keeps its documents after the upload link expires, until the form is discarded.
select set_config('qa.orphan.session_form', gen_random_uuid()::text, true);
select set_config('qa.orphan.path_form', gen_random_uuid()::text || '/online-form.pdf', true);
select set_config('qa.orphan.pre_form', gen_random_uuid()::text, true);
insert into public.upload_sessions(id, store_id, token_hash, expires_at)
values (current_setting('qa.orphan.session_form')::uuid, current_setting('qa.orphan.store')::uuid, repeat('c', 64), now() - interval '3 days');
insert into public.upload_session_files(session_id, store_id, slot, object_path, mime_type, file_size_bytes)
values (current_setting('qa.orphan.session_form')::uuid, current_setting('qa.orphan.store')::uuid, 'identity', current_setting('qa.orphan.path_form'), 'application/pdf', 100);
insert into storage.objects(bucket_id, name, created_at)
values ('application-documents', current_setting('qa.orphan.path_form'), now() - interval '2 days');
insert into public.pre_applications(id, store_id, upload_session_id, full_name, cpf, phone, email, product, amount_cents, consent_at)
values (current_setting('qa.orphan.pre_form')::uuid, current_setting('qa.orphan.store')::uuid, current_setting('qa.orphan.session_form')::uuid,
  'Orphan Form QA', '52998224725', '11988887777', 'orphan@example.invalid', 'Produto QA', 100000, now());

set local role service_role;
do $$begin
  if exists(select 1 from public.orphan_document_objects(500) where object_name = current_setting('qa.orphan.path_form')) then
    raise exception 'documents of a waiting online form were classified as orphaned';
  end if;
end $$;
reset role;

update public.pre_applications set status = 'discarded' where id = current_setting('qa.orphan.pre_form')::uuid;
set local role service_role;
do $$begin
  if not exists(select 1 from public.orphan_document_objects(500) where object_name = current_setting('qa.orphan.path_form')) then
    raise exception 'documents of a discarded online form should be eligible for cleanup';
  end if;
end $$;
reset role;
