-- requires: store-api-product-list.sql

reset role;
do $$
declare
  v_result jsonb;
  v_invalid_cursor_rejected boolean:=false;
begin
  if not has_function_privilege('credmais_go_partner_api',
      'public.go_store_api_list(text,text,text,text,boolean,timestamptz,integer,boolean,timestamptz,uuid,timestamptz,uuid)','execute')
    or has_function_privilege('authenticated',
      'public.go_store_api_list(text,text,text,text,boolean,timestamptz,integer,boolean,timestamptz,uuid,timestamptz,uuid)','execute')
    or has_function_privilege('service_role',
      'public.go_store_api_list(text,text,text,text,boolean,timestamptz,integer,boolean,timestamptz,uuid,timestamptz,uuid)','execute')
    or has_function_privilege('credmais_go_partner_api','public.authorize_store_api_request(text,text,text,text)','execute')
    or has_function_privilege('credmais_go_partner_api','public.list_store_api_resources(uuid,text,timestamptz,integer,timestamptz,uuid)','execute')
    or has_function_privilege('credmais_go_partner_api','public.list_store_api_changes(uuid,text,timestamptz,integer,timestamptz,uuid)','execute') then
    raise exception 'Go partner role is not restricted to its wrapper';
  end if;
  if not has_function_privilege('credmais_go_partner_api',
      'public.go_store_api_product(text,text,text,boolean,text)','execute')
    or has_function_privilege('authenticated',
      'public.go_store_api_product(text,text,text,boolean,text)','execute')
    or has_function_privilege('service_role',
      'public.go_store_api_product(text,text,text,boolean,text)','execute')
    or has_function_privilege('credmais_go_partner_api','public.read_store_api_product(uuid,text)','execute') then
    raise exception 'Go partner role is not restricted to the product wrapper';
  end if;

  grant credmais_go_partner_api to postgres;
  set local role credmais_go_partner_api;
  v_result:=public.go_store_api_list(repeat('9',64),repeat('a',64),'test','produtos',true,now()-interval '1 hour',1,false,null,null,null,null);
  if v_result->'auth'->>'result' is distinct from 'ok'
    or v_result->'page'->'data'->0->>'sku' is distinct from 'QA-LIST-2'
    or v_result->'page'->'next_position' is null then
    raise exception 'Go wrapper did not authorize and read the catalog: %', v_result;
  end if;

  v_result:=public.go_store_api_list(repeat('8',64),repeat('a',64),'test','produtos',true,now()-interval '1 hour',1,false,null,null,null,null);
  if v_result->'auth'->>'result' is distinct from 'unauthorized' or v_result ? 'page' then
    raise exception 'Go wrapper accepted an unknown API key: %', v_result;
  end if;

  v_result:=public.go_store_api_list(repeat('9',64),repeat('a',64),'test','clientes',true,now()-interval '1 hour',1,false,null,null,null,null);
  if v_result->'auth'->>'result' is distinct from 'forbidden' or v_result ? 'page' then
    raise exception 'Go wrapper bypassed the API key scope: %', v_result;
  end if;

  v_result:=public.go_store_api_list(repeat('9',64),repeat('a',64),'test','produtos',false,null,null,false,null,null,null,null);
  if v_result->'auth'->>'result' is distinct from 'ok' or v_result->>'query_invalid' is distinct from 'true' or v_result ? 'page' then
    raise exception 'Go wrapper did not preserve authorization-before-query validation: %', v_result;
  end if;

  begin
    perform public.go_store_api_list(repeat('9',64),repeat('a',64),'test','produtos',true,now()-interval '1 hour',1,false,
      now()-interval '2 hours','10000000-0000-4000-8000-000000000030',null,null);
  exception when sqlstate '22023' then
    v_invalid_cursor_rejected:=true;
  end;
  if not v_invalid_cursor_rejected then raise exception 'cursor preceding since was not rejected as invalid_query'; end if;

  v_result:=public.go_store_api_product(repeat('9',64),repeat('a',64),'test',true,' qa-list-2 ');
  if v_result->'auth'->>'result' is distinct from 'ok'
    or v_result->'product'->>'sku' is distinct from 'QA-LIST-2'
    or v_result->'product' ?| array['cost_cents','store_id','created_by'] then
    raise exception 'Go product wrapper did not preserve the safe SKU lookup: %', v_result;
  end if;

  v_result:=public.go_store_api_product(repeat('9',64),repeat('a',64),'test',false,null);
  if v_result->'auth'->>'result' is distinct from 'ok' or v_result->>'query_invalid' is distinct from 'true' or v_result ? 'product' then
    raise exception 'Go product wrapper did not preserve authorization-before-query validation: %', v_result;
  end if;

  v_result:=public.go_store_api_product(repeat('8',64),repeat('a',64),'test',true,'QA-LIST-2');
  if v_result->'auth'->>'result' is distinct from 'unauthorized' or v_result ? 'product' then
    raise exception 'Go product wrapper accepted an unknown API key: %', v_result;
  end if;
  reset role;
end $$;
