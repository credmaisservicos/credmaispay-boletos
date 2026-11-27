-- requires: store-terms-closure-review.sql
do $$
declare
  v_request private.store_terms_closure_requests;
  v_publication uuid;
  v_other_publication uuid := gen_random_uuid();
  v_operator uuid;
  v_version text;
  v_other_store uuid := gen_random_uuid();
  v_finance uuid := gen_random_uuid();
  v_analyst uuid := gen_random_uuid();
  v_application uuid;
  v_sale uuid;
  v_claims jsonb;
  v_result jsonb;
  v_audit_count bigint;
  v_before jsonb;
begin
  select * into strict v_request from private.store_terms_closure_requests;
  select id,published_by,version into strict v_publication,v_operator,v_version from public.store_terms_publications where published_at is not null;
  select id into strict v_application from public.applications where store_id=v_request.store_id and status='in_review';
  insert into public.store_terms_publications(id,version,effective_on,documents,proposed_by,published_by,published_at)
  values (v_other_publication,'2.0',current_date,'[]',v_request.requested_by,v_operator,now());
  insert into auth.users(id,email) values (v_finance,v_finance||'@example.invalid'),(v_analyst,v_analyst||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values (v_finance,'operator','finance'),(v_analyst,'operator','analyst');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values (gen_random_uuid(),v_finance,'verified','totp',now(),now()),(gen_random_uuid(),v_analyst,'verified','totp',now(),now());
  insert into public.stores(id,name,slug,city,state,neighborhood) values
    (v_other_store,'Loja QA',v_other_store::text,'Outra cidade','SP','Outro bairro');
  update public.stores set city='São Paulo',state='SP',neighborhood='Bairro QA' where id=v_request.store_id;
  -- A request inconsistent with its acceptance must disclose neither unit's data.
  insert into private.store_terms_closure_requests(store_id,acceptance_id,requested_by,requested_at,reviewed_by,reviewed_at)
  values (v_other_store,v_request.acceptance_id,v_request.requested_by,v_request.requested_at,v_request.reviewed_by,v_request.reviewed_at);
  -- The signing fixture already activated the next version. Seed operations from before the pilot.
  update public.store_terms_pilot set enabled=false where store_id=v_request.store_id;
  insert into public.pre_applications(store_id,full_name,cpf,phone,status,consent_at) values
    (v_request.store_id,'Cliente QA','19100000146','11999999999','new',now()),
    (v_request.store_id,'Outro Cliente QA','19100000146','11999999999','opened',now()),
    (v_other_store,'Cliente Segunda Loja','19100000146','11999999999','new',now());
  insert into public.sales(store_id,application_id,sale_amount_cents,entry_cents,installment_count,
    installment_cents,total_installments_cents,created_by)
  values (v_request.store_id,v_application,10000,0,2,5000,10000,v_operator) returning id into v_sale;
  insert into public.store_payouts(store_id,sale_id,source,amount_cents,gross_cents,commission_cents,status)
  values (v_request.store_id,v_sale,'advance',9500,10000,500,'awaiting_approval');
  update public.store_terms_pilot set enabled=true where store_id=v_request.store_id;
  select to_jsonb(s) into v_before from public.stores s where s.id=v_request.store_id;
  select count(*) into v_audit_count from public.audit_events;

  v_claims := jsonb_build_object('role','authenticated','aal','aal2','sub',v_operator,'amr',jsonb_build_array(
    jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))-301))::text,true);
  set local role authenticated;
  begin
    perform public.store_terms_closure_preview(v_publication,v_request.store_id);
    raise exception 'stale MFA can read the closure preview';
  exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_finance))::text,true);
  begin
    perform public.store_terms_closure_preview(v_publication,v_request.store_id);
    raise exception 'finance can read the closure preview';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_analyst))::text,true);
  begin
    perform public.store_terms_closure_preview(v_publication,v_request.store_id);
    raise exception 'analysis can read the closure preview';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',v_claims::text,true);
  if public.store_terms_closure_preview(v_publication,v_other_store) is not null
    or public.store_terms_closure_preview(v_other_publication,v_request.store_id) is not null then
    raise exception 'a wrong store or publication can read the closure preview';
  end if;
  v_result := public.store_terms_closure_preview(v_publication,v_request.store_id);
  if v_result is distinct from (
    '{"store_name":"Loja QA","pre_applications":{"new":1,"opened":1},"applications":{"in_review":1},"sales":{"active":1},"advances":{"awaiting_approval":1}}'::jsonb
    || jsonb_build_object('request',jsonb_build_object('location','Bairro QA · São Paulo/SP','version',v_version,
      'requested_at',v_request.requested_at,'reviewed_at',v_request.reviewed_at))
  ) then
    raise exception 'wrong counts or leaked data in the preview: %',v_result;
  end if;
  reset role;
  if (select to_jsonb(s) from public.stores s where s.id=v_request.store_id) is distinct from v_before
    or (select status from public.applications where id=v_application) is distinct from 'in_review'
    or (select status from public.sales where id=v_sale) is distinct from 'active'
    or (select status from public.store_payouts where sale_id=v_sale) is distinct from 'awaiting_approval'
    or (select count(*) from public.audit_events)<>v_audit_count
    or (select to_jsonb(r) from private.store_terms_closure_requests r where r.store_id=v_request.store_id) is distinct from to_jsonb(v_request) then
    raise exception 'the closure preview changed an operation, request or audit';
  end if;
  if has_function_privilege('anon','public.store_terms_closure_preview(uuid,uuid)','execute')
    or has_function_privilege('service_role','public.store_terms_closure_preview(uuid,uuid)','execute') then
    raise exception 'closure preview has an unauthorized grant';
  end if;

  update private.store_terms_closure_requests set reviewed_at=null,reviewed_by=null where store_id=v_request.store_id;
  set local role authenticated;
  if public.store_terms_closure_preview(v_publication,v_request.store_id) is not null then
    raise exception 'the unreviewed request can read the closure preview';
  end if;
  reset role;
end;
$$;
