-- requires: store-delivery-isolation.sql

set local time zone 'Pacific/Kiritimati';

do $$
declare
  v_store_a uuid := current_setting('qa.delivery.store_a')::uuid;
  v_store_b uuid := current_setting('qa.delivery.store_b')::uuid;
  v_app_a uuid := current_setting('qa.delivery.app_a')::uuid;
  v_app_b uuid := current_setting('qa.delivery.app_b')::uuid;
  v_owner uuid := current_setting('qa.delivery.user_a')::uuid;
  v_finance uuid := gen_random_uuid();
  v_analyst uuid := gen_random_uuid();
  v_day date := (date_trunc('month',now() at time zone 'America/Sao_Paulo')-interval '1 month')::date;
  v_start timestamptz := v_day::timestamp at time zone 'America/Sao_Paulo';
  v_end timestamptz := (v_day+1)::timestamp at time zone 'America/Sao_Paulo';
  v_document uuid;
  v_result jsonb;
  v_item record;
begin
  insert into auth.users(id,email) values(v_finance,v_finance||'@example.invalid'),(v_analyst,v_analyst||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_finance,'operator','finance'),(v_analyst,'operator','analyst');
  update public.stores set segment='otica' where id=v_store_a;
  update public.stores set segment='oficina' where id=v_store_b;
  for v_item in
    select * from (values
      (1,v_app_a,1,'done','gpt-qa',10,5,v_start),
      (2,v_app_a,1,'unavailable','gpt-qa',0,4,v_end-interval '1 microsecond'),
      (3,v_app_a,1,'done','gpt-qa',100,50,v_start-interval '1 microsecond'),
      (4,v_app_a,1,'done','gpt-qa',7,3,v_end),
      (5,v_app_a,2,'done','gpt-qa',800,200,v_start),
      (6,v_app_a,1,'done',null,900,900,v_start),
      (7,v_app_a,1,'unavailable','gpt-qa',0,0,v_start),
      (8,v_app_a,1,'done','gpt-qa',-10,100,v_start),
      (9,v_app_a,1,'processing','gpt-qa',800,800,null),
      (10,v_app_b,1,'failed','gpt-qa',12,31,v_start)
    ) fixtures(number,application_id,attempts,status,model,input_tokens,output_tokens,finished_at)
  loop
    v_document := gen_random_uuid();
    insert into public.application_documents(id,store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,statement_month,uploaded_by)
      select v_document,a.store_id,a.id,'bank_statement','extrato-privado.pdf','application/pdf',1000,
        a.store_id||'/'||a.id||'/'||v_document||'.pdf',(v_day-make_interval(months=>v_item.number))::date,a.created_by
      from public.applications a where a.id=v_item.application_id;
    insert into public.application_statement_runs(document_id,application_id,store_id,attempts,status,model,input_tokens,output_tokens,started_at,finished_at)
      select v_document,a.id,a.store_id,v_item.attempts,v_item.status,v_item.model,v_item.input_tokens,v_item.output_tokens,
        coalesce(v_item.finished_at,v_start)-interval '1 hour',v_item.finished_at
      from public.applications a where a.id=v_item.application_id;
  end loop;

  if has_function_privilege('anon','public.operator_statement_ai_usage(date,date,uuid,text)','execute')
    or has_function_privilege('service_role','public.operator_statement_ai_usage(date,date,uuid,text)','execute') then
    raise exception 'statement usage function grants are broader than the finance report';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.operator_statement_ai_usage(v_day,v_day,v_store_a,null);
    raise exception 'store admin could read statement usage';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_analyst,'aal','aal2')::text,true);
  begin
    perform public.operator_statement_ai_usage(v_day,v_day,null,null);
    raise exception 'credit analyst could read the finance report';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal1')::text,true);
  begin
    perform public.operator_statement_ai_usage(v_day,v_day,null,null);
    raise exception 'finance without MFA could read statement usage';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal2')::text,true);
  if (select count(*) from public.application_statement_runs)<>0 then
    raise exception 'finance gained raw statement access';
  end if;
  v_result := public.operator_statement_ai_usage(v_day-1,v_day,v_store_a,'otica');
  if v_result is distinct from jsonb_build_array(
    jsonb_build_object('month',(v_day-interval '1 month')::date,'statement_count',1,'input_tokens',100,'output_tokens',50),
    jsonb_build_object('month',v_day,'statement_count',2,'input_tokens',10,'output_tokens',9)) then
    raise exception 'wrong São Paulo month, retry inclusion or exposed fields: %',v_result;
  end if;
  if public.operator_statement_ai_usage(v_day,v_day,null,'oficina') is distinct from
    jsonb_build_array(jsonb_build_object('month',v_day,'statement_count',1,'input_tokens',12,'output_tokens',31))
    or public.operator_statement_ai_usage(v_day,v_day,v_store_a,'oficina') is distinct from
    jsonb_build_array(jsonb_build_object('month',v_day,'statement_count',0,'input_tokens',0,'output_tokens',0))
    or public.operator_statement_ai_usage(v_day,v_day,null,null) is distinct from
    jsonb_build_array(jsonb_build_object('month',v_day,'statement_count',3,'input_tokens',22,'output_tokens',40)) then
    raise exception 'store and segment scoping or recorded zero is wrong';
  end if;
  begin
    perform public.operator_statement_ai_usage(v_day-801,v_day,null,null);
    raise exception 'range beyond the receipts report limit was accepted';
  exception when invalid_parameter_value then null; end;
  reset role;
end;
$$;
