-- requires: store-network-overview.sql
-- The overview fixture grants the matrix administration of root + branch to qa.net.owner.
select set_config('qa.st.root_product', gen_random_uuid()::text, true);
select set_config('qa.st.branch_product', gen_random_uuid()::text, true);
select set_config('qa.st.other_product', gen_random_uuid()::text, true);
insert into public.store_products(id,store_id,name,sku,price_cents,installment_count,track_stock,stock_qty) values
  (current_setting('qa.st.root_product')::uuid,current_setting('qa.net.root')::uuid,'Armação Transferência QA','QAST-1',15000,3,true,5);
insert into public.store_products(id,store_id,name,sku,price_cents,installment_count,track_stock,stock_qty,network_source_product_id) values
  (current_setting('qa.st.branch_product')::uuid,current_setting('qa.net.branch')::uuid,'Armação Transferência QA','QAST-1',15000,3,true,0,current_setting('qa.st.root_product')::uuid);
insert into public.store_products(id,store_id,name,sku,price_cents,installment_count,track_stock,stock_qty,network_source_product_id) values
  (current_setting('qa.st.other_product')::uuid,current_setting('qa.net.other')::uuid,'Cópia fora da rede QA','QAST-1',15000,3,true,50,current_setting('qa.st.root_product')::uuid);

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
set local role authenticated;
do $$
declare v jsonb; v_row jsonb; v_id uuid;
begin
  v := public.store_network_stock('Transferência');
  select p into v_row from jsonb_array_elements(v->'products') p where p->>'key' = current_setting('qa.st.root_product');
  if v_row is null or jsonb_array_length(v_row->'units') <> 2 then raise exception 'network stock row: %', v_row; end if;
  if exists (select 1 from jsonb_array_elements(v_row->'units') u where u->>'store_id' = current_setting('qa.net.other')) then
    raise exception 'a store outside the network appeared in the stock';
  end if;

  begin
    perform public.create_stock_transfer(current_setting('qa.net.root')::uuid, current_setting('qa.net.branch')::uuid, current_setting('qa.st.root_product')::uuid, null, 6);
    raise exception 'sent more than the origin has';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.create_stock_transfer(current_setting('qa.net.root')::uuid, current_setting('qa.net.other')::uuid, current_setting('qa.st.root_product')::uuid, null, 1);
    raise exception 'sent to a store outside the network';
  exception when insufficient_privilege then null; end;

  v_id := public.create_stock_transfer(current_setting('qa.net.root')::uuid, current_setting('qa.net.branch')::uuid, current_setting('qa.st.root_product')::uuid, null, 3, 'Cliente na filial');
  perform set_config('qa.st.transfer', v_id::text, true);
  if (select status from public.stock_transfers where id = v_id) is distinct from 'em_transito' then raise exception 'transfer not in transit'; end if;
  if jsonb_array_length(public.store_network_transfers('em_transito')->'items') <> 1 then raise exception 'network transfer list'; end if;
end
$$;
reset role;
do $$begin
  if (select stock_qty from public.store_products where id = current_setting('qa.st.root_product')::uuid) <> 2 then raise exception 'origin was not debited'; end if;
  if (select stock_qty from public.store_products where id = current_setting('qa.st.branch_product')::uuid) <> 0 then raise exception 'destination credited before receipt'; end if;
end$$;

-- The branch admin (no network administration) confirms the receipt inside the branch.
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$begin
  if not exists (select 1 from public.stock_transfers where id = current_setting('qa.st.transfer')::uuid) then raise exception 'branch cannot see its incoming transfer'; end if;
  begin
    perform public.finish_stock_transfer(current_setting('qa.st.transfer')::uuid, 'cancelar');
    raise exception 'destination cancelled the transfer';
  exception when insufficient_privilege then null; end;
  if public.finish_stock_transfer(current_setting('qa.st.transfer')::uuid, 'receber') <> 'ok' then raise exception 'receipt failed'; end if;
  if public.finish_stock_transfer(current_setting('qa.st.transfer')::uuid, 'receber') <> 'already' then raise exception 'receipt repeated'; end if;
  begin
    perform public.store_network_stock();
    raise exception 'branch admin read the network stock';
  exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
  if (select stock_qty from public.store_products where id = current_setting('qa.st.branch_product')::uuid) <> 3 then raise exception 'destination was not credited'; end if;
  if (select count(*) from public.stock_movements where transfer_id = current_setting('qa.st.transfer')::uuid) <> 2 then raise exception 'movements of the transfer'; end if;
end$$;

-- A cancelled transfer returns the pieces to the origin.
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
set local role authenticated;
do $$declare v_id uuid; begin
  v_id := public.create_stock_transfer(current_setting('qa.net.root')::uuid, current_setting('qa.net.branch')::uuid, current_setting('qa.st.root_product')::uuid, null, 2);
  if public.finish_stock_transfer(v_id, 'cancelar') <> 'ok' then raise exception 'cancel failed'; end if;
end$$;
reset role;
do $$begin
  if (select stock_qty from public.store_products where id = current_setting('qa.st.root_product')::uuid) <> 2 then raise exception 'cancelled transfer did not return stock'; end if;
end$$;

-- Transfer movements are never reversed by the manual stock reversal (it would create or erase pieces).
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
set local role authenticated;
do $$declare v_movement uuid; begin
  select id into v_movement from public.stock_movements where transfer_id = current_setting('qa.st.transfer')::uuid and store_id = current_setting('qa.net.root')::uuid;
  if v_movement is null then raise exception 'origin transfer movement not visible'; end if;
  begin
    perform public.reverse_stock_movement(v_movement, 'Teste de estorno');
    raise exception 'transfer movement was reversed';
  exception when object_not_in_prerequisite_state then null; end;
end$$;
reset role;
