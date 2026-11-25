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
