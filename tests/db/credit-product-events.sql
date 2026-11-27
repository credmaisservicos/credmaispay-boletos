-- requires: store-modules.sql
do $$
declare
  v_store uuid:=current_setting('qa.sm.store_a')::uuid;
  v_other uuid:=current_setting('qa.sm.store_b')::uuid;
  v_owner uuid:=current_setting('qa.sm.user_a')::uuid;
  v_operator uuid:=current_setting('qa.sm.operator')::uuid;
  v_app uuid:=gen_random_uuid();
  v_sale uuid;
  v_due date:=(now() at time zone 'America/Sao_Paulo')::date+14;
  v_doc record;
  v_documents jsonb:='[]';
  v_path text;
  v_portal_hash text:=repeat('a',64);
  v_delivery jsonb;
  v_delivery_id uuid;
  v_delivery_token uuid;
  v_contract_sha text;
  v_pdf_sha text:=repeat('c',64);
  v_pdf_path text;
  v_counts jsonb;
begin
  if exists(select 1 from private.product_events where store_id in (v_store,v_other)) then
    raise exception 'unpiloted dependency produced events';
  end if;
  update public.feature_flags set state='pilot' where key='metricas_de_uso';
  insert into public.feature_flag_stores(flag_key,store_id) values('metricas_de_uso',v_store);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_app,gen_random_uuid(),v_store,current_setting('qa.sm.customer_a')::uuid,10000,1,10000,v_due,v_owner,now());
  reset role;

  for v_doc in select * from (values('identity',null::date),('address',null),('other_income',null),('bank_statement',date '2026-01-01')) x(kind,month) loop
    v_path:=v_store||'/'||v_app||'/'||gen_random_uuid()||'.pdf';
    insert into storage.objects(bucket_id,name) values('application-documents',v_path);
    v_documents:=v_documents||jsonb_build_array(jsonb_build_object('document_type',v_doc.kind,'file_name','QA.pdf','mime_type','application/pdf',
      'file_size_bytes',100,'object_path',v_path,'statement_month',v_doc.month,'additional_statement_months',
      case when v_doc.kind='bank_statement' then array[date '2026-02-01',date '2026-03-01'] else '{}'::date[] end));
  end loop;
  set local role authenticated;
  perform public.submit_application(v_app,v_documents);
  perform public.submit_application(v_app,v_documents);
  reset role;
  update public.applications set submitted_at=now()-interval '20 minutes' where id=v_app;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_operator)::text,true);
  perform set_config('request.headers','{}',true);
  set local role authenticated;
  perform public.start_application_review(v_app);
  perform public.review_application(v_app,'needs_information','Synthetic review request',null,null,null,null,null,array['identity']);
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  perform public.submit_application(v_app,'[]'::jsonb);
  reset role;
  update public.applications set submitted_at=now()-interval '31 days' where id=v_app;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_operator)::text,true);
  perform set_config('request.headers','{}',true);
  set local role authenticated;
  perform public.review_application(v_app,'approved',null,10000,0,1,0,v_due,'{}');
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  v_sale:=public.complete_sale(v_app,v_due);
  reset role;
  set constraints sales_create_contract, sales_zz_require_contract immediate;
  select body_sha256 into strict v_contract_sha from public.sale_contracts where sale_id=v_sale;
  insert into public.customer_portal_links(store_id,sale_id,token_hash,expires_at,created_by) values(v_store,v_sale,v_portal_hash,now()+interval '1 day',v_owner);
  v_pdf_path:=v_sale||'/'||gen_random_uuid()||'.pdf';
  insert into storage.objects(bucket_id,name,user_metadata) values('sale-contracts',v_pdf_path,jsonb_build_object('sha256',v_pdf_sha));
  set local role authenticated;
  v_delivery:=public.claim_sale_link_delivery(v_sale,'email',v_portal_hash);
  reset role;
  v_delivery_id:=(v_delivery->>'delivery_id')::uuid;
  v_delivery_token:=(v_delivery->>'delivery_token')::uuid;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  perform set_config('request.headers','{}',true);
  set local role service_role;
  if v_delivery->>'status' is distinct from 'reserved' or not public.begin_operational_delivery(v_delivery_id,v_delivery_token)
    or not public.finish_operational_delivery(v_delivery_id,v_delivery_token,'sent','{"email":"accepted"}')
    or public.finish_operational_delivery(v_delivery_id,v_delivery_token,'sent','{"email":"accepted"}') then
    raise exception 'delivery setup or retry failed';
  end if;
  if public.customer_accept_contract_with_evidence(current_setting('qa.sm.token_a'),v_sale,'Synthetic customer A',v_contract_sha,
      '192.0.2.10','Synthetic browser',true,now(),v_pdf_sha,v_pdf_path) is distinct from 'accepted'
    or public.customer_accept_contract_with_evidence(current_setting('qa.sm.token_a'),v_sale,'Synthetic customer A',v_contract_sha,
      '192.0.2.10','Synthetic browser',true,now(),v_pdf_sha,v_pdf_path) is distinct from 'already_accepted' then
    raise exception 'contract setup or retry failed';
  end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.sm.user_b'))::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  set local role authenticated;
  insert into public.applications(request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(gen_random_uuid(),v_other,current_setting('qa.sm.customer_b')::uuid,10000,1,10000,v_due,current_setting('qa.sm.user_b')::uuid,now());
  reset role;

  select jsonb_object_agg(x.event,x.n) into v_counts from (select event,count(*) n from private.product_events where store_id=v_store group by event) x;
  if v_counts is distinct from '{"application.started":1,"application.submitted":1,"analysis.queued":2,"analysis.opened":1,"analysis.decided":2,"sale.completed":1,"contract.link_sent":1,"contract.accepted":1}'::jsonb
    or exists(select 1 from private.product_events where store_id=v_other) then
    raise exception 'event counts or pilot isolation did not match: %',v_counts;
  end if;
  if not exists(select 1 from private.product_events where store_id=v_store and event='analysis.decided' and
      properties='{"outcome":"needs_information","duration_minutes":20}' and panel='operador' and actor_role='operator')
    or not exists(select 1 from private.product_events where store_id=v_store and event='analysis.decided' and properties='{"outcome":"approved"}')
    or not exists(select 1 from private.product_events where store_id=v_store and event='contract.accepted' and
      properties='{"channel":"customer_session","duration_minutes":0}' and panel='cliente' and actor_role='customer') then
    raise exception 'canonical duration, property or actor projection did not match';
  end if;
  if private.product_event_duration(now(),now()+interval '720 hours') is distinct from 43200
    or private.product_event_duration(now(),now()-interval '1 second') is not null
    or private.product_event_duration(now(),'infinity') is not null then raise exception 'duration bounds failed'; end if;

  begin
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values('analysis.decided','operador',v_store,'operator',jsonb_build_object('outcome','approved','application_id',v_app));
    raise exception 'identifying property was accepted';
  exception when check_violation then null; end;
  begin
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values('analysis.decided','operador',v_store,'operator','{"outcome":"approved","duration_minutes":43201}');
    raise exception 'out of range duration was accepted';
  exception when check_violation then null; end;
  if has_table_privilege('authenticated','private.product_events','SELECT,INSERT')
    or has_function_privilege('authenticated','private.insert_credit_product_event(text,text,uuid,text,jsonb)','EXECUTE') then
    raise exception 'instrumentation became a browser API';
  end if;
end;
$$;
