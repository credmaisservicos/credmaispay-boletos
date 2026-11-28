-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid := current_setting('qa.delivery.user_a')::uuid;
  v_customer uuid := current_setting('qa.delivery.customer_a')::uuid;
  v_operator uuid := gen_random_uuid();
  v_apps uuid[];
  v_docs uuid[];
  v_baseline jsonb;
  v_counts jsonb;
  v_start timestamptz := now() - interval '10 years';
begin
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  select jsonb_object_agg(check_key,item_count) into v_baseline from public.system_health();
  if not (v_baseline ?& array['ai_reviews_pending','statement_extractions_pending']) then
    raise exception 'analysis queue counts were omitted';
  end if;

  insert into auth.users(id,email) values(v_operator,v_operator||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','admin');
  update public.stores set segment='pneus' where id=v_store;
  select array_agg(gen_random_uuid() order by n),array_agg(gen_random_uuid() order by n)
    into v_apps,v_docs from generate_series(1,207) as g(n);

  insert into public.applications(id,request_key,store_id,customer_id,status,proposed_sale_amount_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,submitted_at,buyer_company)
  select v_apps[n],gen_random_uuid(),v_store,v_customer,case when n=3 then 'draft' else 'submitted' end,
    10000,1,10000,current_date,v_owner,now(),case when n<>3 then v_start+make_interval(secs=>n) end,
    case when n=10 then '{"cnpj":"12ABC34501DE35","legal_name":"Empresa QA","address":"Rua QA 100"}'::jsonb end
  from generate_series(1,207) as g(n);
  insert into public.application_documents(id,store_id,application_id,document_type,file_name,mime_type,file_size_bytes,
    object_path,statement_month,active,uploaded_by)
  select v_docs[n],v_store,v_apps[n],case when n=9 then 'payslip' else 'bank_statement' end,
    'documento-qa.pdf','application/pdf',128,v_store||'/'||v_apps[n]||'/'||v_docs[n]||'.pdf',
    case when n<>9 then date_trunc('month',current_date)::date end,n<>8,v_owner
  from generate_series(1,207) as g(n);

  insert into public.application_ai_review_claims(application_id,worker_id,expires_at)
    values (v_apps[1],'qa-active',now()+interval '5 minutes'),(v_apps[6],'qa-expired',now()-interval '1 minute');
  insert into public.application_ai_reviews(application_id,store_id,recommendation,summary,model)
    values(v_apps[2],v_store,'unavailable','Resultado sintético.', 'qa');
  insert into public.application_statement_runs(document_id,application_id,store_id,status,attempts,started_at)
    values (v_docs[4],v_apps[4],v_store,'processing',1,now()),
      (v_docs[5],v_apps[5],v_store,'failed',3,now()),
      (v_docs[6],v_apps[6],v_store,'processing',1,now()-interval '11 minutes'),
      (v_docs[7],v_apps[7],v_store,'done',1,now());

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.system_health();
    raise exception 'store accessed global analysis queue totals';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_operator,'aal','aal2')::text,true);
  if has_table_privilege('authenticated','private.statement_extraction_queue_candidates','SELECT')
    or has_table_privilege('authenticated','private.ai_review_queue_candidates','SELECT')
    or has_function_privilege('authenticated','public.ai_review_queue(integer)','EXECUTE')
    or has_function_privilege('authenticated','public.statement_extraction_queue(integer)','EXECUTE') then
    raise exception 'aggregate access exposed worker data';
  end if;
  select jsonb_object_agg(check_key,item_count) into v_counts from public.system_health();
  if (v_counts->>'ai_reviews_pending')::bigint is distinct from (v_baseline->>'ai_reviews_pending')::bigint + 203
    or (v_counts->>'statement_extractions_pending')::bigint is distinct from (v_baseline->>'statement_extractions_pending')::bigint + 201 then
    raise exception 'analysis counts were capped or included the wrong items';
  end if;
  reset role;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if (select id from public.ai_review_queue(1)) is distinct from v_apps[4]
    or (select id from public.statement_extraction_queue(1)) is distinct from v_docs[1]
    or (select count(*) from public.ai_review_queue(300))<>200
    or (select count(*) from public.statement_extraction_queue(300))<>200 then
    raise exception 'worker queue ordering or limits changed';
  end if;
  reset role;
end $$;
