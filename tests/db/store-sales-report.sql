-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_other uuid:=gen_random_uuid(); v_cashier uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date-20;
  v_start timestamptz:=v_day::timestamp at time zone 'America/Sao_Paulo';
  v_report jsonb;
begin
  insert into auth.users(id,email) values(v_cashier,v_cashier||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_cashier,v_store,'store_staff','caixa','{"financeiro_ler":true,"financeiro_exportar":false,"propostas_ler":false}'::jsonb);
  insert into public.stores(id,name,slug) values(v_other,'Another unit','reports-other-'||v_other);
  update public.stores set segment='otica' where id=v_store;
  update public.sales set created_at=v_start where id=v_sale;
  update public.applications set sale_description='Kit sintético',submitted_at=v_start
    where id=(select application_id from public.sales where id=v_sale);
  insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,total_cents,sold_by,paid_at)
    values(v_store,gen_random_uuid(),repeat('1',64),'pix',120,v_owner,v_start-interval '1 second'),
      (v_store,gen_random_uuid(),repeat('2',64),'pix',230,v_owner,v_start),
      (v_store,gen_random_uuid(),repeat('3',64),'pix',340,v_owner,v_start+interval '24 hours'),
      (v_other,gen_random_uuid(),repeat('4',64),'pix',999,v_owner,v_start);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_report:=public.store_sales_report(v_day,v_day,true);
  if v_report->'periods'->0->>'sales_cents' is distinct from '10000' or v_report->'periods'->1->>'sales_cents' is distinct from '0'
    or not exists(select 1 from jsonb_array_elements(v_report->'groups') r where r->>'dimension'='segment'
      and r->>'channel'='retail' and r->>'label'='otica' and r->>'amount_cents'='230')
    or not exists(select 1 from jsonb_array_elements(v_report->'groups') r where r->>'dimension'='product'
      and r->>'channel'='credit' and r->>'label'='kit sintético' and r->>'amount_cents'='10000')
    or not exists(select 1 from jsonb_array_elements(v_report->'groups') r where r->>'dimension'='seller' and r->>'channel'='retail')
    then raise exception 'report lost its local-date sales or grouped dimensions: %',v_report; end if;
  if v_report::text like '%@example.invalid%' then raise exception 'report leaked staff email'; end if;
  if not public.record_data_export('loja/relatorios',array['de','ate'],10,false,null,jsonb_build_object('de',v_day,'ate',v_day)) then
    raise exception 'report export not recorded'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_cashier,'aal','aal2')::text,true);
  v_report:=public.store_sales_report(v_day,v_day,false);
  if v_report->'insights' is distinct from 'null'::jsonb or exists(select 1 from jsonb_array_elements(v_report->'groups') r where r->>'dimension'<>'segment') then
    raise exception 'cashier without proposal scope received names, products or private insights'; end if;
  begin perform public.store_sales_report(v_day,v_day,true);
    raise exception 'cashier exported without permission'; exception when insufficient_privilege then null; end;
  begin perform public.record_data_export('loja/relatorios',array['de','ate'],1);
    raise exception 'cashier could audit an unauthorized export'; exception when insufficient_privilege then null; end;
  begin perform public.store_sales_report(v_day+1,v_day,false);
    raise exception 'reversed range was accepted'; exception when invalid_parameter_value then null; end;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  begin perform public.store_sales_report(v_day,v_day,false);
    raise exception 'foreign unit header changed the report scope'; exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
