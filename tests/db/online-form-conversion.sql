-- Online fichas with all required uploads become one submitted application and keep unit isolation.
select set_config('qa.online.store', gen_random_uuid()::text, true);
select set_config('qa.online.other_store', gen_random_uuid()::text, true);
select set_config('qa.online.user', gen_random_uuid()::text, true);
select set_config('qa.online.other_user', gen_random_uuid()::text, true);
select set_config('qa.online.pre', gen_random_uuid()::text, true);
select set_config('qa.online.incomplete', gen_random_uuid()::text, true);
select set_config('qa.online.session', gen_random_uuid()::text, true);
select set_config('qa.online.incomplete_session', gen_random_uuid()::text, true);

insert into auth.users(id, email) values
  (current_setting('qa.online.user')::uuid, 'online-form-store@example.invalid'),
  (current_setting('qa.online.other_user')::uuid, 'online-form-other@example.invalid');
insert into public.stores(id, name, slug) values
  (current_setting('qa.online.store')::uuid, 'Online form QA', 'online-form-' || current_setting('qa.online.store')),
  (current_setting('qa.online.other_store')::uuid, 'Other online form QA', 'online-other-' || current_setting('qa.online.other_store'));
insert into public.user_memberships(user_id, store_id, role)
values (current_setting('qa.online.user')::uuid, current_setting('qa.online.store')::uuid, 'store_admin'),
  (current_setting('qa.online.other_user')::uuid, current_setting('qa.online.other_store')::uuid, 'store_admin');
insert into public.upload_sessions(id, store_id, token_hash, expires_at) values
  (current_setting('qa.online.session')::uuid, current_setting('qa.online.store')::uuid, repeat('c', 64), now() + interval '1 day'),
  (current_setting('qa.online.incomplete_session')::uuid, current_setting('qa.online.store')::uuid, repeat('d', 64), now() + interval '1 day');
insert into public.pre_applications(id, store_id, upload_session_id, full_name, cpf, phone, email, product, amount_cents, consent_at)
values
  (current_setting('qa.online.pre')::uuid, current_setting('qa.online.store')::uuid, current_setting('qa.online.session')::uuid,
   'Online Form QA', '52998224725', '11988887777', 'online@example.invalid', 'Produto QA', 100000, now()),
  (current_setting('qa.online.incomplete')::uuid, current_setting('qa.online.store')::uuid, current_setting('qa.online.incomplete_session')::uuid,
   'Incomplete Form QA', '16205208077', '11988887778', 'incomplete@example.invalid', 'Produto QA', 100000, now());

insert into public.upload_session_files(session_id, store_id, slot, object_path, mime_type, file_size_bytes)
select current_setting('qa.online.session')::uuid, current_setting('qa.online.store')::uuid, slot,
  current_setting('qa.online.store') || '/sessions/' || current_setting('qa.online.session') || '/' || slot || '.jpg',
  'image/jpeg', 1000
from unnest(array['identity','address','bank_statement_1','bank_statement_2','bank_statement_3','payslip']) slot;
insert into public.upload_session_files(session_id, store_id, slot, object_path, mime_type, file_size_bytes)
values (current_setting('qa.online.incomplete_session')::uuid, current_setting('qa.online.store')::uuid, 'identity',
  current_setting('qa.online.store') || '/sessions/' || current_setting('qa.online.incomplete_session') || '/identity.jpg', 'image/jpeg', 1000);
insert into storage.objects(bucket_id, name, created_at)
select 'application-documents', object_path, now() from public.upload_session_files
where session_id in (current_setting('qa.online.session')::uuid, current_setting('qa.online.incomplete_session')::uuid);

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$
declare v_app uuid; v_again uuid;
begin
  v_app := public.convert_pre_application(current_setting('qa.online.pre')::uuid);
  v_again := public.convert_pre_application(current_setting('qa.online.pre')::uuid);
  perform set_config('qa.online.app', v_app::text, true);
  if v_app is null or v_again is distinct from v_app then raise exception 'conversion was not idempotent'; end if;
  if (select count(*) from public.applications where request_key = current_setting('qa.online.pre')::uuid) <> 1 then
    raise exception 'conversion created more than one application';
  end if;
  if not exists(select 1 from public.applications where id=v_app and status='submitted' and origin='online_form'
    and proposed_sale_amount_cents=100000 and consent_at is not null and created_by is null) then
    raise exception 'online application did not preserve submitted state, amount, consent or system origin';
  end if;
  if (select count(*) from public.application_documents where application_id=v_app and active) <> 6 then
    raise exception 'online application did not attach all uploaded documents';
  end if;
  if not exists(select 1 from public.pre_applications where id=current_setting('qa.online.pre')::uuid
    and application_id=v_app and status='converted') then raise exception 'pre-application was not linked back'; end if;
  if not exists(select 1 from public.audit_events where application_id=v_app and event_type='application.submitted'
    and details->>'pre_application_id'=current_setting('qa.online.pre')) then raise exception 'conversion audit is missing'; end if;
  if public.convert_pre_application(current_setting('qa.online.incomplete')::uuid) is not null then
    raise exception 'incomplete form was converted';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.online.user'))::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store',current_setting('qa.online.store'))::text, true);
set local role authenticated;
do $$
begin
  if not exists(select 1 from public.applications where request_key=current_setting('qa.online.pre')::uuid)
    or exists(select 1 from public.applications where store_id=current_setting('qa.online.other_store')::uuid) then
    raise exception 'store RLS isolation failed';
  end if;
end $$;
reset role;
