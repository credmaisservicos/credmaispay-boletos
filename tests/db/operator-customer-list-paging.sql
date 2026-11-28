-- requires: store-modules.sql
update public.customers set birth_date=(date_trunc('month',now() at time zone 'America/Sao_Paulo')+interval '19 days'-interval '30 years')::date
where id=current_setting('qa.sm.customer_a')::uuid;
insert into public.customers(store_id,full_name,cpf,phone,email,created_by,created_at,birth_date)
values(current_setting('qa.sm.store_b')::uuid,'Synthetic customer A newer','19000000001','11900000001','sm-a@example.invalid',
  current_setting('qa.sm.user_b')::uuid,now()+interval '1 minute',null);
update public.applications set status='sale_completed', consent_at=now() where id=current_setting('qa.sm.app')::uuid;
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at)
select current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,v.n,
  (now() at time zone 'America/Sao_Paulo')::date+v.days,v.cents,v.status,
  case when v.status='paid' then now() end
from (values (1,-1,1000,'issued'),(2,7,2000,'issued'),(3,14,3000,'paid')) as v(n,days,cents,status);

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_result jsonb; v_second jsonb; v_scoped jsonb; v_late jsonb; v_birthday jsonb;
begin
  v_result:=public.operator_customer_list(null,null,1,0);
  v_second:=public.operator_customer_list(null,null,1,1);
  if v_result->>'total' is distinct from '2' or v_second->>'total' is distinct from '2'
    or v_result#>>'{rows,0,name}' is distinct from 'Synthetic customer A newer'
    or jsonb_array_length(v_result#>'{rows,0,store_ids}')<>2
    or v_result#>>'{rows,0,purchases}' is distinct from '1'
    or v_result#>>'{rows,0,on_time}' is distinct from '1'
    or v_result#>>'{rows,0,open_cents}' is distinct from '3000'
    or v_result#>>'{rows,0,overdue_cents}' is distinct from '1000'
    or v_second#>>'{rows,0,cpf}' is distinct from '19000000002'
    or v_second#>>'{rows,0,open_cents}' is distinct from '0'
    or public.operator_customer_list(null,'',1,2) is distinct from '{"total":2,"rows":[]}'::jsonb then
    raise exception 'customer list page counts, representatives or balances differ: %, %',v_result,v_second;
  end if;
  v_scoped:=public.operator_customer_list('newer',null,1,0);
  if v_scoped#>>'{rows,0,open_cents}' is distinct from '3000' or jsonb_array_length(v_scoped#>'{rows,0,store_ids}')<>1 then
    raise exception 'search stopped including financial history from the other registration: %',v_scoped;
  end if;
  v_late:=public.operator_customer_list(null,'atraso',1,0);
  if v_late->>'total' is distinct from '1' or v_late#>>'{rows,0,overdue_cents}' is distinct from '1000'
    or public.operator_customer_list(null,'atraso',1,1)->'rows' is distinct from '[]'::jsonb then
    raise exception 'financial filter counted before evaluating balances: %',v_late;
  end if;
  v_birthday:=public.operator_customer_list(null,'aniversariantes',1,0);
  if v_birthday->>'total' is distinct from '1' or v_birthday#>>'{rows,0,sort_day}' is distinct from '20'
    or v_birthday#>>'{rows,0,purchases}' is distinct from '1' then
    raise exception 'birthday search ignored the other matching registration: %',v_birthday;
  end if;
end$$;
reset role;

update public.customers set created_at=now() where cpf='19000000001';
select set_config('qa.customer_list.tie_name', (
  select full_name from public.customers where cpf='19000000001' order by id limit 1
), true);
set local role authenticated;
do $$begin
  if public.operator_customer_list(null,null,1,0)#>>'{rows,0,name}'
    is distinct from current_setting('qa.customer_list.tie_name') then
    raise exception 'the unfiltered page did not break equal timestamps by customer ID';
  end if;
end$$;
reset role;
