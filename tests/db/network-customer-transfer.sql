-- requires: store-network-overview.sql

select set_config('qa.net.transfer_destination',gen_random_uuid()::text,true);
insert into public.stores(id,name,slug,parent_store_id) values(current_setting('qa.net.transfer_destination')::uuid,
  'QA Segunda Filial','qa-transfer-'||current_setting('qa.net.transfer_destination'),current_setting('qa.net.root')::uuid);
select set_config('qa.net.transfer_customer',id::text,true) from public.customers where store_id=current_setting('qa.net.branch')::uuid;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
update public.customers set birth_date='1990-01-01',monthly_income_cents=43210,address_line='Endereço privativo QA',occupation='Profissão QA'
where id=current_setting('qa.net.transfer_customer')::uuid;

insert into public.customer_sessions(cpf,token_hash,expires_at,revoked_at)
select cpf,encode(extensions.digest(repeat(token,43),'sha256'),'hex'),now()+expires,revoked from (values
  ('52998224725','a',interval '1 hour',null::timestamptz),('11144477735','b',interval '1 hour',null::timestamptz),
  ('52998224725','c',interval '-1 hour',null::timestamptz),('52998224725','d',interval '1 hour',now())
) fixture(cpf,token,expires,revoked);

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_customer uuid:=current_setting('qa.net.transfer_customer')::uuid;
begin
  if public.store_customer_transfer_options(v_customer) is not null then raise exception 'local branch received network operations'; end if;
  begin
    perform public.request_store_customer_transfer(v_customer,current_setting('qa.net.transfer_destination')::uuid);
    raise exception 'local branch created a network transfer';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_customer uuid:=current_setting('qa.net.transfer_customer')::uuid; v_destination uuid:=current_setting('qa.net.transfer_destination')::uuid;
  v_transfer uuid; v_options jsonb;
begin
  begin
    perform public.request_store_customer_transfer(v_customer,current_setting('qa.net.other')::uuid);
    raise exception 'customer transfer allowed a store outside the network';
  exception when insufficient_privilege then null;
  end;
  if public.request_store_customer_transfer(v_customer,v_destination) is distinct from 'requested'
    or public.request_store_customer_transfer(v_customer,v_destination) is distinct from 'requested' then
    raise exception 'request does not safely handle replay';
  end if;
  v_options:=public.store_customer_transfer_options(v_customer);
  v_transfer:=(v_options->'latest'->>'id')::uuid;
  if v_transfer is null or v_options->'latest'->>'status' is distinct from 'awaiting_consent'
    or public.finish_store_customer_transfer(v_customer,v_transfer,'complete') is distinct from 'requires_consent' then
    raise exception 'transfer can proceed without the exact consent case';
  end if;
  perform set_config('qa.net.transfer_first',v_transfer::text,true);
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$
declare v_transfer uuid:=current_setting('qa.net.transfer_first')::uuid; v_list jsonb:=public.customer_network_transfers(repeat('a',43));
begin
  if v_list->0->>'id' is distinct from v_transfer::text or v_list->0->>'destination_name' is distinct from 'QA Segunda Filial'
    or v_list::text like '%52998224725%' or v_list::text like '%Endereço privativo QA%'
    or public.customer_network_transfers(repeat('b',43)) is distinct from '[]'::jsonb
    or public.respond_customer_network_transfer(repeat('b',43),v_transfer,true,1) is distinct from 'unavailable'
    or public.respond_customer_network_transfer(repeat('c',43),v_transfer,true,1) is distinct from 'invalid_session'
    or public.respond_customer_network_transfer(repeat('d',43),v_transfer,true,1) is distinct from 'invalid_session'
    or public.respond_customer_network_transfer(repeat('a',43),v_transfer,true,2) is distinct from 'invalid' then
    raise exception 'customer consent leaked or accepted an invalid session or version';
  end if;
  if public.respond_customer_network_transfer(repeat('a',43),v_transfer,true,1) is distinct from 'consented'
    or public.respond_customer_network_transfer(repeat('a',43),v_transfer,false,1) is distinct from 'declined' then
    raise exception 'the customer could not authorize and withdraw before finishing';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_customer uuid:=current_setting('qa.net.transfer_customer')::uuid;
  v_destination uuid:=current_setting('qa.net.transfer_destination')::uuid; v_transfer uuid;
begin
  if public.finish_store_customer_transfer(v_customer,current_setting('qa.net.transfer_first')::uuid,'complete') is distinct from 'unavailable' then
    raise exception 'withdrawn consent still authorizes transfer';
  end if;
  perform public.request_store_customer_transfer(v_customer,v_destination);
  v_transfer:=(public.store_customer_transfer_options(v_customer)->'latest'->>'id')::uuid;
  if v_transfer is null or v_transfer=current_setting('qa.net.transfer_first')::uuid then raise exception 'replacement case reused old consent'; end if;
  perform set_config('qa.net.transfer_current',v_transfer::text,true);
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select public.respond_customer_network_transfer(repeat('a',43),current_setting('qa.net.transfer_current')::uuid,true,1);
reset role;

insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
select current_setting('qa.net.transfer_destination')::uuid,'QA Cadastro prévio',cpf,phone,email,created_by
from public.customers where id=current_setting('qa.net.transfer_customer')::uuid;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_customer uuid:=current_setting('qa.net.transfer_customer')::uuid; v_transfer uuid:=current_setting('qa.net.transfer_current')::uuid;
begin
  if public.store_customer_transfer_options(v_customer)->'latest'->>'duplicate' is distinct from 'true'
    or public.finish_store_customer_transfer(v_customer,v_transfer,'complete') is distinct from 'duplicate'
    or (select archived_at from public.customers where id=v_customer) is not null then
    raise exception 'duplicate review overwrote a registration or closed the source';
  end if;
end;
$$;
reset role;

do $$
begin
  if not exists(select 1 from public.customers where store_id=current_setting('qa.net.transfer_destination')::uuid and full_name='QA Cadastro prévio') then
    raise exception 'existing destination details changed';
  end if;
end;
$$;
delete from public.customers where store_id=current_setting('qa.net.transfer_destination')::uuid and full_name='QA Cadastro prévio';

set local role authenticated;
do $$
declare v_customer uuid:=current_setting('qa.net.transfer_customer')::uuid; v_transfer uuid:=current_setting('qa.net.transfer_current')::uuid;
begin
  if public.finish_store_customer_transfer(v_customer,v_transfer,'complete') is distinct from 'completed'
    or public.finish_store_customer_transfer(v_customer,v_transfer,'complete') is distinct from 'completed' then
    raise exception 'consented branch transfer failed or duplicated a case';
  end if;
end;
$$;
reset role;

do $$
declare v_source uuid:=current_setting('qa.net.branch')::uuid; v_destination uuid:=current_setting('qa.net.transfer_destination')::uuid;
  v_customer uuid:=current_setting('qa.net.transfer_customer')::uuid; v_case private.network_customer_transfers;
begin
  select * into v_case from private.network_customer_transfers where id=current_setting('qa.net.transfer_current')::uuid;
  if v_case.consented_at is null or v_case.consent_session_id is null or v_case.consent_version<>1 or v_case.completed_at is null
    or not exists(select 1 from public.customers where id=v_customer and store_id=v_source and archived_at is not null)
    or not exists(select 1 from public.customers where id=v_case.destination_customer_id and store_id=v_destination and cpf='52998224725'
      and full_name='QA Network Customer' and archived_at is null and monthly_income_cents is null and birth_date is null
      and occupation is null and address_line is null) then raise exception 'transfer failed to record proof, separate history or minimize contact data'; end if;
  if (select count(*) from public.sales where store_id=v_source)<>2
    or not exists(select 1 from public.sale_contracts where store_id=v_source)
    or exists(select 1 from public.applications where store_id=v_destination or customer_id=v_case.destination_customer_id) then
    raise exception 'existing sales, applications or contracts moved across branches';
  end if;
  if (select count(*) from public.audit_events where event_type='customer.network_transfer_completed' and store_id=v_source
    and details->>'transfer_id'=v_case.id::text)<>1
    or not exists(select 1 from public.audit_events where event_type='customer.network_transfer_received' and store_id=v_destination
      and details->>'transfer_id'=v_case.id::text)
    or not exists(select 1 from public.audit_events where event_type='customer.network_transfer_consent_withdrawn' and store_id=v_source) then
    raise exception 'could not trace consent, withdrawal and both transfer audit records';
  end if;
end;
$$;
