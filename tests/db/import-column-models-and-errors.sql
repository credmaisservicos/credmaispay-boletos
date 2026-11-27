-- requires: store-delivery-isolation.sql

do $$
declare
  v_a uuid:=current_setting('qa.delivery.store_a')::uuid; v_b uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid; v_other uuid:=current_setting('qa.delivery.user_b')::uuid;
  v_model uuid; v_job uuid; v_report jsonb; v_expired uuid;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_a)::text,true);
  set local role authenticated;
  begin
    perform public.save_store_import_column_model('products','Produtos QA','{"precocentavos":"cpf"}');
    raise exception 'catalog model accepted customer fields';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_store_import_column_model('customers','Modelo QA','{"doc":"cpf","dcto":"cpf"}');
    raise exception 'template accepted a duplicate target';
  exception when invalid_parameter_value then null;
  end;
  v_model:=public.save_store_import_column_model('customers','Modelo QA','{"documento":"cpf","nome":"full_name","ignorar":""}');
  if public.save_store_import_column_model('customers','MODELO QA','{"identificacao":"cpf"}') is distinct from v_model then
    raise exception 'save created a duplicate named template';
  end if;
  if not exists(select 1 from public.import_column_models where id=v_model and name='MODELO QA' and columns='{"identificacao":"cpf"}'::jsonb)
    or has_table_privilege('authenticated','public.import_column_models','INSERT') then raise exception 'model lost normalized columns or opened direct writes'; end if;

  v_job:=public.preview_store_customer_import('[{"line":42,"cpf":"11111111111","full_name":"Linha privada QA","email":"qa@example.test"}]',true);
  select jsonb_agg(to_jsonb(r)) into v_report from public.export_store_import_errors(v_job) r;
  if v_report is distinct from '[{"row_number":1,"source_line":42,"error_codes":["invalid_cpf"]}]'::jsonb then
    raise exception 'report emitted sensitive cells or did not resolve the original position';
  end if;
  v_expired:=public.preview_store_product_import('[{"sku":"QAMODEL-1"}]');
  reset role;
  delete from public.import_rows where job_id=v_expired;
  set local role authenticated;
  begin
    perform public.export_store_import_errors(v_expired);
    raise exception 'report accepted missing or expired staging';
  exception when sqlstate 'P0D05' then null;
  end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_b)::text,true);
  set local role authenticated;
  if exists(select 1 from public.import_column_models where id=v_model) then raise exception 'model bleed across units'; end if;
  begin
    perform public.export_store_import_errors(v_job);
    raise exception 'another store downloaded error positions';
  exception when insufficient_privilege then null;
  end;
  if public.save_store_import_column_model('customers','Modelo QA','{"cadastro":"cpf"}') is not distinct from v_model then
    raise exception 'same name overwrote another unit''s model';
  end if;
  reset role;

  if (select details from public.audit_events where event_type='data.exported' and store_id=v_a and actor_id=v_owner
       and details->>'job_id'=v_job::text) is distinct from jsonb_build_object('scope','loja/importacoes/erros','job_id',v_job,'kind','customers','row_count',1)
    or has_function_privilege('anon','public.export_store_import_errors(uuid)','EXECUTE') then
    raise exception 'error export lost the audit boundary';
  end if;
end;
$$;
