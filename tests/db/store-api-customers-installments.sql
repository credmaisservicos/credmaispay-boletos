-- requires: store-delivery-isolation.sql

-- Customer and installment listings stay in the key's unit, need their own scope and flag late installments.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_sale uuid:=current_setting('qa.delivery.sale_a')::uuid;
  v_key uuid;
  v_page jsonb;
begin
  if private.valid_store_api_key_scopes(array['clientes:ler','clientes:gravar','produtos:ler','produtos:gravar',
      'solicitacoes:ler','vendas:ler','antecipacoes:ler','parcelas:ler']) is not true then
    raise exception 'a key cannot hold all scopes';
  end if;
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes)
    values(v_store,gen_random_uuid(),'QA parcelas','test','cmp_test_parcelas',decode(repeat('8',64),'hex'),array['clientes:ler','parcelas:ler'])
    returning id into v_key;
  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status)
    values(v_store,v_sale,1,current_date-5,10000,'sent')
    on conflict (sale_id,installment_number) do update set due_on=current_date-5,status='sent';
  update private.store_api_runtime set environment='test';
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;

  v_page:=public.list_store_api_resources(v_key,'parcelas','2000-01-01',100,null,null);
  if jsonb_array_length(v_page->'data')<>1 or (v_page->'data'->0->>'sale_id')::uuid<>v_sale
    or (v_page->'data'->0->>'overdue')::boolean is not true then
    raise exception 'installment listing is wrong: %', v_page;
  end if;
  v_page:=public.list_store_api_resources(v_key,'clientes','2000-01-01',100,null,null);
  if jsonb_array_length(v_page->'data')<>1 or v_page->'data'->0->>'cpf' is distinct from '19100000146' then
    raise exception 'customer listing is wrong: %', v_page;
  end if;
  begin
    perform public.list_store_api_resources(v_key,'produtos','2000-01-01',100,null,null);
    raise exception 'listing without scope was served';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
