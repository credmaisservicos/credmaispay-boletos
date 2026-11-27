-- requires: store-delivery-isolation.sql

do $$
declare
  v_since timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - 30)::timestamp at time zone 'America/Sao_Paulo');
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid := current_setting('qa.delivery.user_a')::uuid;
  v_admin uuid := '44700000-0000-4000-8000-000000000001';
  v_analyst uuid := '44700000-0000-4000-8000-000000000002';
  v_finance uuid := '44700000-0000-4000-8000-000000000003';
  v_payout uuid;
  v_tied uuid := gen_random_uuid();
  v_unknown uuid := gen_random_uuid();
  v_operator_started uuid := gen_random_uuid();
  v_result jsonb;
begin
  insert into auth.users(id,email) values(v_admin,'admin-report@example.invalid'),(v_analyst,'analyst-report@example.invalid'),(v_finance,'finance-report@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin'),(v_analyst,'operator','analyst'),(v_finance,'operator','finance');
  insert into public.store_payouts(store_id,sale_id,source,amount_cents,gross_cents,commission_cents,status)
  values(v_store,current_setting('qa.delivery.sale_a')::uuid,'advance',9000,10000,1000,'awaiting_approval') returning id into v_payout;

  insert into public.customer_requests(cpf,customer_name,kind,message,created_at)
    select '00000000000','Cliente QA','duvida','Mensagem privada QA',v_since from generate_series(1,5200);
  insert into public.customer_requests(cpf,customer_name,kind,message,status,created_at,responded_at,responded_by) values
    ('00000000000','Cliente QA','duvida','Mensagem privada QA','answered',v_since,v_since+interval '1 minute',v_finance),
    ('00000000000','Cliente QA','duvida','Mensagem privada QA','closed',v_since,v_since+interval '3 minutes',null),
    ('00000000000','Cliente QA','duvida','Mensagem privada QA','cancelled',v_since,null,null),
    ('00000000000','Cliente QA','duvida','Mensagem privada QA','open',v_since-interval '1 millisecond',null,null);

  insert into public.support_tickets(store_id,subject,category,created_at)
    select v_store,'Assunto privado QA','documentos',v_since from generate_series(1,5200);
  insert into public.support_tickets(id,store_id,subject,category,status,opened_by_operator,created_at) values
    (v_tied,v_store,'Assunto privado QA','documentos','answered',false,v_since),
    (v_unknown,v_store,'Assunto privado QA','acesso','closed',false,v_since),
    (v_operator_started,v_store,'Assunto privado QA','contrato','answered',true,v_since),
    (gen_random_uuid(),v_store,'Assunto privado QA','outro','open',false,v_since-interval '1 millisecond');
  insert into public.support_tickets(store_id,subject,category,payout_id,payout_dispute_expected_cents,created_at)
    values(v_store,'Contestação de antecipação QA','antecipacao',v_payout,9500,v_since);
  with units as (
    insert into public.stores(name,slug)
      select 'Unidade Relatório '||n,'qa-service-report-'||n from generate_series(1,10) n
      returning id,slug
  )
  insert into public.support_tickets(store_id,subject,category,created_at)
    select u.id,'Assunto privado QA',
      (array['solicitacao','vendas','contrato','repasse','mensalidade','cobranca','acesso','cadastro','sistema','outro'])[replace(u.slug,'qa-service-report-','')::integer],v_since
    from units u;

  insert into public.support_messages(id,ticket_id,store_id,author_id,from_operator,body,created_at) values
    ('44700001-0000-4000-8000-000000000002',v_tied,v_store,v_finance,true,'Resposta privada QA',v_since+interval '10 minutes'),
    ('44700001-0000-4000-8000-000000000001',v_tied,v_store,v_analyst,true,'Resposta privada QA',v_since+interval '10 minutes'),
    (gen_random_uuid(),v_tied,v_store,v_owner,false,'Resposta privada QA',v_since+interval '1 minute'),
    (gen_random_uuid(),v_tied,v_store,v_admin,true,'Resposta privada QA',v_since+interval '1 hour'),
    (gen_random_uuid(),v_unknown,v_store,null,true,'Resposta privada QA',v_since+interval '30 minutes'),
    (gen_random_uuid(),v_operator_started,v_store,v_admin,true,'Resposta privada QA',v_since);

  if has_function_privilege('anon','public.operator_service_report()','execute') then raise exception 'anonymous report access'; end if;
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.operator_service_report();
    raise exception 'store admin could load the global report';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_admin,'role','authenticated','aal','aal1')::text,true);
  begin
    perform public.operator_service_report();
    raise exception 'operator without MFA could load the report';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_admin,'role','authenticated','aal','aal2')::text,true);
  v_result := public.operator_service_report();
  if v_result->'requests' is distinct from '{"total":5203,"open":5200,"answered":1,"closed":1,"response_count":2,"average_ms":120000}'::jsonb
    or v_result->'tickets' is distinct from '{"total":5214,"open":5211,"answered":2,"closed":1,"response_count":2,"average_ms":1200000}'::jsonb then
    raise exception 'complete counts, dates, status or response sampling are wrong';
  end if;
  if v_result->'agents' is distinct from '[{"label":"analyst-report@example.invalid","requests":0,"request_average_ms":null,"tickets":1,"ticket_average_ms":600000},{"label":"finance-report@example.invalid","requests":1,"request_average_ms":60000,"tickets":0,"ticket_average_ms":null}]'::jsonb then
    raise exception 'the first operator response or the agent attribution is wrong';
  end if;
  if jsonb_array_length(v_result->'categories') <> 8 or jsonb_array_length(v_result->'stores') <> 8
    or v_result->'categories'->0 is distinct from '{"key":"documentos","total":5201}'::jsonb
    or v_result->'stores'->0 is distinct from '{"label":"Delivery A","total":5203}'::jsonb then
    raise exception 'store or category rankings are wrong or unbounded';
  end if;
  if length(v_result::text) > 6000 or v_result::text ~ 'Mensagem privada|Assunto privado|Resposta privada|"00000000000"|payout_dispute_expected_cents' then
    raise exception 'report contains row material or exceeds the expected aggregate payload';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_finance,'role','authenticated','aal','aal2')::text,true);
  v_result := public.operator_service_report();
  if v_result->'tickets'->>'total' is distinct from '5214'
    or v_result->'agents'->0->>'label' is distinct from 'Operador …000002'
    or v_result::text like '%@example.invalid%' then raise exception 'finance saw the wrong cases or leaked operator e-mail'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_analyst,'role','authenticated','aal','aal2')::text,true);
  v_result := public.operator_service_report();
  if v_result->'tickets'->>'total' is distinct from '5213' or v_result->'stores'->0->>'total' is distinct from '5202'
    or v_result::text like '%@example.invalid%' then raise exception 'analyst saw a restricted dispute or operator e-mail'; end if;
  reset role;
end;
$$;
