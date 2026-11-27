-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_cashier uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date-30;
  v_start timestamptz:=v_day::timestamp at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  insert into auth.users(id,email) values(v_cashier,v_cashier||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_cashier,v_store,'store_staff','caixa','{"financeiro_ler":true,"mensalidade_ler":true,"consultas_ler":false,"consultas_recarregar":false}'::jsonb);
  update public.sales set commission_cents=700,created_at=v_start where id=v_sale;
  insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,total_cents,sold_by,paid_at)
    values(v_store,gen_random_uuid(),repeat('1',64),'pix',2100,v_owner,v_start);
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on,status) values
    (v_store,'monthly',v_day,1300,v_day+30,'open'),(v_store,'monthly',v_day+1,2000,v_day+1,'cancelled');
  insert into public.bureau_consultations(store_id,requested_by,source,document_type,document,items,item_prices,status,charged_cents,refunded_cents,sandbox,consent_at,created_at,finished_at)
    values(v_store,v_owner,'store','cpf','68000000010',array['synthetic'],'{}','concluido',600,100,false,v_start-interval '1 day',v_start-interval '1 day',v_start),
      (v_store,v_owner,'store','cpf','68000000011',array['synthetic'],'{}','concluido',3000,0,true,v_start,v_start,v_start),
      (v_store,v_owner,'store','cpf','68000000012',array['synthetic'],'{}','processando',500,0,false,v_start,v_start,null);
  insert into public.store_credit_topups(store_id,amount_cents,status,paid_at,created_at)
    values(v_store,5000,'paid',v_start,v_start);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_result:=public.store_sales_report(v_day,v_day+1,true)->'financial_result';
  if v_result is distinct from '{"credit_cents":10000,"retail_cents":2100,"commission_cents":700,"fee_cents":1300,"consultation_cents":500,"result_cents":9600}'::jsonb then
    raise exception 'incorrect sales result after contractual tariffs or net consultation expense: %',v_result; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_cashier,'aal','aal2')::text,true);
  v_result:=public.store_sales_report(v_day,v_day+1,false)->'financial_result';
  if v_result->'consultation_cents' is distinct from 'null'::jsonb or v_result->'result_cents' is distinct from 'null'::jsonb
    or v_result->>'fee_cents' is distinct from '1300' then raise exception 'restricted result exposed a hidden cost: %',v_result; end if;
  reset role;
end;
$$;
