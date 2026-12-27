-- requires: store-modules.sql
do $$
declare
  v_finance uuid := gen_random_uuid();
  v_store uuid := current_setting('qa.sm.store_a')::uuid;
  v_owner uuid := current_setting('qa.sm.user_a')::uuid;
  v_cpf text;
  v_request uuid;
  v_attachment uuid;
  v_name text := 'QA contact privileges ' || gen_random_uuid();
  v_answer jsonb;
  v_legacy jsonb;
  v_access_path text;
  v_path text;
  v_access_mime text;
  v_access_removed timestamptz;
begin
  with candidates as materialized (
    select lpad(trunc(random() * 100000000000)::bigint::text, 11, '0') cpf from generate_series(1, 2500)
  )
  select c.cpf into v_cpf from candidates c
  where private.valid_cpf(c.cpf) and not exists (select 1 from public.customers u where u.cpf = c.cpf)
    and not exists (select 1 from public.customer_requests r where r.cpf = c.cpf) limit 1;
  if v_cpf is null then raise exception 'synthetic CPF fixture unavailable'; end if;

  insert into auth.users(id,email) values (v_finance, v_finance || '@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values (v_finance, 'operator', 'finance');
  insert into public.customers(store_id,cpf,full_name,phone,email,created_by)
    values (v_store, v_cpf, v_name, '11900000000', 'qa-inbox@example.invalid', v_owner);
  insert into public.customer_requests(cpf, customer_name, store_id, kind, message)
    values (v_cpf, v_name, v_store, 'duvida', 'QA request without personal data') returning id into v_request;
  v_path := v_cpf || '/' || gen_random_uuid() || '.pdf';
  insert into public.customer_request_attachments(request_id, cpf, object_path, mime_type, file_size_bytes)
    values (v_request, v_cpf, v_path, 'application/pdf', 1) returning id into v_attachment;

  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance)::text, true);
  set local role authenticated;
  if not exists (select 1 from public.customer_requests where id = v_request and assignee_id is null and status = 'open')
    or not exists (select 1 from public.customer_request_attachments where id = v_attachment and request_id = v_request and storage_removed_at is null) then
    raise exception 'finance lost the metadata used by the inbox or download route';
  end if;
  select a.object_path, a.mime_type, a.storage_removed_at
    into v_access_path, v_access_mime, v_access_removed
    from private.operator_customer_attachment_access(v_attachment, v_request) a;
  if v_access_path is distinct from v_path
    or v_access_mime is distinct from 'application/pdf' or v_access_removed is not null then
    raise exception 'authorized operator did not receive the attachment for storage access';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal1','sub',v_finance)::text, true);
  begin
    perform * from private.operator_customer_attachment_access(v_attachment, v_request);
    raise exception 'operator without MFA accessed attachment storage metadata';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text, true);
  begin
    perform * from private.operator_customer_attachment_access(v_attachment, v_request);
    raise exception 'store user accessed operator attachment storage metadata';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance)::text, true);
  begin
    perform cpf from public.customer_requests where id = v_request;
    raise exception 'structured request CPF remained readable';
  exception when insufficient_privilege then null; end;
  begin
    perform cpf from public.customer_request_attachments where id = v_attachment;
    raise exception 'structured attachment CPF remained readable';
  exception when insufficient_privilege then null; end;
  begin
    perform object_path from public.customer_request_attachments where id = v_attachment;
    raise exception 'legacy key containing CPF remained readable';
  exception when insufficient_privilege then null; end;

  v_legacy := public.customer_request_inbox_page('abertos', v_name, v_store, 1, 50);
  if v_legacy#>>'{items,0,id}' is distinct from v_request::text
    or v_legacy#>>'{items,0,cpf}' is distinct from '***.***.***-' || right(v_cpf, 2)
    or (v_legacy ? 'contacts') or position(v_cpf in v_legacy::text) > 0
    or public.customer_request_inbox_page('abertos', v_cpf, v_store, 1, 50)->>'count' is distinct from '0' then
    raise exception 'legacy inbox lost its safe projection';
  end if;
  if jsonb_typeof(public.operator_service_report()) is distinct from 'object'
    or jsonb_typeof(public.operator_customer_inbox_metrics()) is distinct from 'object' then
    raise exception 'service reports lost access to approved columns';
  end if;
  perform 1 from public.operator_ratings_totals(null, null, false);
  v_answer := public.answer_customer_request(v_request, 'QA synthetic answer', true);
  if v_answer is distinct from jsonb_build_object('name',v_name,'phone','11900000000','email','qa-inbox@example.invalid')
    or not exists (select 1 from public.customer_requests where id = v_request and status = 'closed' and response = 'QA synthetic answer') then
    raise exception 'reply disclosed CPF or lost its saved answer or notification contacts';
  end if;
  reset role;

  if (select count(*) from public.audit_events where actor_id = v_finance and event_type = 'customer_attachment.accessed'
      and details->>'attachment_id' = v_attachment::text and details->>'request_id' = v_request::text) <> 1 then
    raise exception 'authorized attachment access was not audited exactly once';
  end if;

  if not has_column_privilege('service_role', 'public.customer_request_attachments', 'object_path', 'SELECT')
    or has_column_privilege('authenticated', 'public.customer_requests', 'cpf', 'SELECT')
    or has_column_privilege('authenticated', 'public.customer_request_attachments', 'object_path', 'SELECT')
    or not has_function_privilege('authenticated', 'private.operator_attachment_access_allowed()', 'EXECUTE')
    or has_function_privilege('anon', 'private.operator_attachment_access_allowed()', 'EXECUTE')
    or has_function_privilege('service_role', 'private.operator_attachment_access_allowed()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'private.operator_customer_attachment_access(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'private.operator_customer_attachment_access(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('service_role', 'private.operator_customer_attachment_access(uuid,uuid)', 'EXECUTE')
    or to_regprocedure('public.operator_customer_attachment_access(uuid,uuid)') is not null then
    raise exception 'explicit grants permit an unintended data path';
  end if;
end;
$$;

