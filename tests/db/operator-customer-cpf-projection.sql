-- requires: store-modules.sql
select set_config('qa.customer_cpf.finance',gen_random_uuid()::text,true);
select set_config('qa.customer_cpf.analyst',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.customer_cpf.finance')::uuid,'customer-cpf-finance@example.invalid'),
  (current_setting('qa.customer_cpf.analyst')::uuid,'customer-cpf-analyst@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values
  (current_setting('qa.customer_cpf.finance')::uuid,'operator','finance'),
  (current_setting('qa.customer_cpf.analyst')::uuid,'operator','analyst');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.customer_cpf.finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_list jsonb; begin
  v_list:=public.operator_customer_list('Synthetic customer A',null,50,0);
  if v_list#>>'{rows,0,cpf}' is distinct from '***.***.***-01'
    or v_list#>>'{rows,0,customer_id}' is distinct from current_setting('qa.sm.customer_a') or v_list::text like '%19000000001%' then
    raise exception 'finance customer list leaked full CPF or lost opaque preview reference';end if;
  if public.operator_customer_list('19000000001',null,50,0)->>'total' is distinct from '0' then
    raise exception 'finance matched a CPF through search';end if;
  if public.operator_customer_list('11900000001',null,50,0)#>>'{rows,0,customer_id}' is distinct from current_setting('qa.sm.customer_a') then
    raise exception 'finance lost phone search';end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.customer_cpf.analyst'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if public.operator_customer_list('19000000001',null,50,0)#>>'{rows,0,cpf}' is distinct from '19000000001' then
    raise exception 'credit analyst lost full CPF or CPF search';end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  begin perform public.operator_customer_list('Synthetic customer A',null,50,0);
    raise exception 'store read operator customer list'; exception when insufficient_privilege then null; end;
end $$;
reset role;
