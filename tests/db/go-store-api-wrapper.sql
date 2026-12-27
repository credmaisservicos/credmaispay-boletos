-- requires: store-api-product-list.sql

reset role;
do $$
declare
  v_result jsonb;
  v_invalid_cursor_rejected boolean:=false;
  v_invalid_lookup_rejected boolean:=false;
  v_customer_cpf text;
  v_customer_id uuid:=gen_random_uuid();
  v_protocol text;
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
  if not has_function_privilege('credmais_go_partner_api',
      'public.go_store_api_lookup(text,text,text,text,text)','execute')
    or has_function_privilege('authenticated',
      'public.go_store_api_lookup(text,text,text,text,text)','execute')
    or has_function_privilege('service_role',
      'public.go_store_api_lookup(text,text,text,text,text)','execute')
    or has_function_privilege('credmais_go_partner_api','public.lookup_store_api_resource(uuid,text,text)','execute') then
    raise exception 'Go partner role is not restricted to the lookup wrapper';
  end if;

  update private.api_keys set scopes=array['produtos:ler']
    where key_hash=decode(repeat('9',64),'hex');
  v_customer_cpf:='19100000191';
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
    values(v_customer_id,current_setting('qa.delivery.store_a')::uuid,'Go lookup QA',v_customer_cpf,'','',current_setting('qa.delivery.user_a')::uuid);
  update public.applications set status='submitted',submitted_at=coalesce(submitted_at,now())
    where id=current_setting('qa.delivery.app_a')::uuid returning protocol into strict v_protocol;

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
  update private.api_keys set scopes=array['produtos:ler','clientes:ler','solicitacoes:ler'] where key_hash=decode(repeat('9',64),'hex');
  set local role credmais_go_partner_api;
  v_result:=public.go_store_api_lookup(repeat('9',64),repeat('a',64),'test','clientes',v_customer_cpf);
  if v_result->'auth'->>'result' is distinct from 'ok'
    or v_result->'resource'->>'id' is distinct from v_customer_id::text
    or v_result->'resource' ?| array['cpf','monthly_income_cents','store_id'] then
    raise exception 'Go wrapper did not preserve the safe customer lookup: %', v_result;
  end if;

  v_result:=public.go_store_api_lookup(repeat('9',64),repeat('a',64),'test','solicitacoes',lower(v_protocol));
  if v_result->'auth'->>'result' is distinct from 'ok'
    or v_result->'resource'->>'protocol' is distinct from v_protocol
    or v_result->'resource' ?| array['customer_id','proposed_sale_amount_cents','store_notes'] then
    raise exception 'Go wrapper did not preserve the safe request lookup: %', v_result;
  end if;

  reset role;
  update private.api_keys set scopes=array['clientes:ler'] where key_hash=decode(repeat('9',64),'hex');
  set local role credmais_go_partner_api;
  v_result:=public.go_store_api_lookup(repeat('9',64),repeat('a',64),'test','clientes',v_customer_cpf);
  if v_result->'auth'->>'result' is distinct from 'ok' or v_result->'resource'->>'id' is distinct from v_customer_id::text then
    raise exception 'clientes:ler did not authorize its matching lookup: %', v_result;
  end if;
  v_result:=public.go_store_api_lookup(repeat('9',64),repeat('a',64),'test','solicitacoes',lower(v_protocol));
  if v_result->'auth'->>'result' is distinct from 'forbidden' or v_result ? 'resource' then
    raise exception 'clientes:ler authorized a solicitacoes lookup: %', v_result;
  end if;

  reset role;
  update private.api_keys set scopes=array['solicitacoes:ler'] where key_hash=decode(repeat('9',64),'hex');
  set local role credmais_go_partner_api;
  v_result:=public.go_store_api_lookup(repeat('9',64),repeat('a',64),'test','clientes',v_customer_cpf);
  if v_result->'auth'->>'result' is distinct from 'forbidden' or v_result ? 'resource' then
    raise exception 'solicitacoes:ler authorized a clientes lookup: %', v_result;
  end if;
  v_result:=public.go_store_api_lookup(repeat('9',64),repeat('a',64),'test','solicitacoes',lower(v_protocol));
  if v_result->'auth'->>'result' is distinct from 'ok' or v_result->'resource'->>'protocol' is distinct from v_protocol then
    raise exception 'solicitacoes:ler did not authorize its matching lookup: %', v_result;
  end if;

  reset role;
  update private.api_keys set scopes=array['produtos:ler','clientes:ler','solicitacoes:ler'] where key_hash=decode(repeat('9',64),'hex');
  set local role credmais_go_partner_api;

  v_result:=public.go_store_api_lookup(repeat('8',64),repeat('a',64),'test','clientes','not-a-cpf');
  if v_result->'auth'->>'result' is distinct from 'unauthorized' or v_result ? 'resource' then
    raise exception 'Go lookup wrapper validated input before rejecting an unknown API key: %', v_result;
  end if;

  begin
    perform public.go_store_api_lookup(repeat('9',64),repeat('a',64),'test','clientes','not-a-cpf');
  exception when sqlstate '22023' then
    v_invalid_lookup_rejected:=true;
  end;
  if not v_invalid_lookup_rejected then raise exception 'invalid CPF was not rejected after key authorization'; end if;
  reset role;
end $$;
