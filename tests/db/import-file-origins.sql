-- requires: store-delivery-isolation.sql

do $$
declare v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid; v_products uuid; v_customers uuid;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  begin
    perform public.preview_store_product_import('[{"name":"Produto QA","price_cents":1200}]','fill_missing','api');
    raise exception 'store format preview accepted the unimplemented API origin';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.preview_store_customer_import('[{"cpf":"00000000000"}]',false,'fill_missing','json');
    raise exception 'JSON customer import skipped the declaration';
  exception when invalid_parameter_value then null;
  end;
  v_products:=public.preview_store_product_import('[{"name":"Produto QA","sku":"QA-FORMAT","price_cents":1200}]','fill_missing','spreadsheet');
  v_customers:=public.preview_store_customer_import('[{"cpf":"00000000000"}]',true,'fill_missing','json');
  if not exists(select 1 from public.import_jobs where id=v_products and kind='products' and origin='spreadsheet')
    or not exists(select 1 from public.import_jobs where id=v_customers and kind='customers' and origin='json' and legal_basis_confirmed_at is not null) then
    raise exception 'file provenance was lost in staging';
  end if;
  if public.apply_store_product_import(v_products) is distinct from '{"created":1,"updated":0,"skipped":0,"rejected":0}'::jsonb then
    raise exception 'spreadsheet row did not reach the established product pipeline';
  end if;
  reset role;
  if not exists(select 1 from public.audit_events where store_id=v_store and actor_id=v_owner
      and event_type='import.legal_basis_confirmed' and details->>'job_id'=v_customers::text and details->>'origin'='json')
    or not exists(select 1 from public.audit_events where store_id=v_store and actor_id=v_owner
      and event_type='import.products_applied' and details->>'job_id'=v_products::text and details->>'origin'='spreadsheet')
    or has_function_privilege('anon','public.preview_store_product_import(jsonb,text,text)','EXECUTE') then
    raise exception 'file origin or authorization was lost in audit or grants';
  end if;
end;
$$;
