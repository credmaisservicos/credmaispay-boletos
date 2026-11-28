-- requires: scoped-operator-workspaces.sql
select set_config('qa.search.finance',gen_random_uuid()::text,true);
select set_config('qa.search.analyst',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.search.finance')::uuid,'search-finance@example.invalid'),
  (current_setting('qa.search.analyst')::uuid,'search-analyst@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values
  (current_setting('qa.search.finance')::uuid,'operator','finance'),
  (current_setting('qa.search.analyst')::uuid,'operator','analyst');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.search.finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_profile jsonb; v_list jsonb; v_customer uuid:=current_setting('qa.sm.customer_a')::uuid; begin
  if exists(select 1 from public.operator_search_customers('19000000001'))
    or not exists(select 1 from public.operator_search_customers('11900000001') where id=v_customer and cpf='***.***.***-01') then
    raise exception 'finance global search exposed CPF or lost phone lookup';end if;
  v_profile:=public.operator_finance_customer(v_customer);
  if v_profile->>'cpf' is distinct from '***.***.***-01' or v_profile::text like '%19000000001%'
    or not (v_profile->'customer_ids' ? v_customer::text) then
    raise exception 'finance did not receive the masked profile and its customer IDs';end if;
  if public.operator_finance_customer(gen_random_uuid()) is not null then raise exception 'unknown profile appeared';end if;
  v_list:=public.operator_customer_list(null,null,50,0);
  if v_list::text like '%19000000001%' or not exists (
    select 1 from jsonb_array_elements(v_list->'rows') record
    where record->>'cpf'='***.***.***-01' and record->>'customer_id'=v_customer::text
  ) then raise exception 'finance unfiltered list did not preserve the masked customer reference'; end if;
  if not exists(select 1 from public.sales where id=current_setting('qa.sm.sale')::uuid and application_id=current_setting('qa.sm.app')::uuid)
    or not exists(select 1 from public.installments where id=current_setting('qa.work.part')::uuid and sale_id=current_setting('qa.sm.sale')::uuid) then
    raise exception 'finance lost direct lookup by sale and installment IDs';end if;
  if public.record_collection_contact(current_setting('qa.sm.sale')::uuid,current_setting('qa.work.part')::uuid,'phone','no_answer',null,null) is null then
    raise exception 'finance lost the existing authorized collection path';end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.search.analyst'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if not exists(select 1 from public.operator_search_customers('19000000001') where cpf='19000000001') then
    raise exception 'analyst lost CPF lookup';end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.opfn.collection'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  begin perform public.operator_finance_customer(current_setting('qa.sm.customer_a')::uuid);
    raise exception 'scoped collections inherited legacy customer finance profile'; exception when insufficient_privilege then null; end;
  begin perform public.operator_search_customers('Synthetic customer A');
    raise exception 'scoped collections inherited legacy global search'; exception when insufficient_privilege then null; end;
  begin perform public.operator_customer_list(null,null,50,0);
    raise exception 'scoped collections inherited the unfiltered legacy customer list'; exception when insufficient_privilege then null; end;
end $$;
reset role;
