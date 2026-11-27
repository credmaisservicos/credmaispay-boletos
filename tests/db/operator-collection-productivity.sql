-- requires: store-modules.sql
select set_config('qa.productivity.author_a',gen_random_uuid()::text,true);
select set_config('qa.productivity.author_b',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.productivity.author_a')::uuid,'collect-a@example.invalid'),
  (current_setting('qa.productivity.author_b')::uuid,'collect-b@example.invalid');
insert into public.user_memberships(user_id,role,operator_role,display_name,active) values
  (current_setting('qa.productivity.author_a')::uuid,'operator','finance','Operação QA A',true),
  (current_setting('qa.productivity.author_b')::uuid,'operator','finance','Operação QA B',false);
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at,paid_amount_cents)
select current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,n,due_on,10000,status,paid_at,received
from (values
  (1,'2025-01-01'::date,'paid','2025-01-15 13:00Z'::timestamptz,5000),
  (2,'2025-01-01','paid','2025-01-15 13:00Z',4000),
  (3,'2025-01-01','paid','2025-01-15 13:00Z',3000),
  (4,'2025-01-15','paid','2025-01-15 13:00Z',7000),
  (5,'2025-01-01','paid','2025-01-15 13:00Z',null),
  (6,'2025-01-01','paid','2025-01-15 13:00Z',6000),
  (7,'2025-01-01','issued',null,null),
  (8,'2025-01-01','paid','2025-01-16 02:30Z',8000),
  (9,'2025-01-01','paid','2025-01-16 03:30Z',9000)
) f(n,due_on,status,paid_at,received);
insert into public.collection_contacts(store_id,sale_id,installment_id,channel,outcome,promised_on,promise_status,promise_closed_at,created_by,created_at)
select current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,i.id,'phone',f.outcome,f.promised_on,f.state,
  case when f.state<>'open' then f.happened_at+interval '1 hour' end,
  case when f.author is not null then current_setting('qa.productivity.author_'||f.author)::uuid end,f.happened_at
from (values
  (1,'promised','a','2025-01-15 09:00Z'::timestamptz,'2025-01-16'::date,'open'),
  (1,'promised','b','2025-01-15 10:00Z','2025-01-16','open'),
  (1,'promised','a','2025-01-15 11:00Z','2025-01-16','cancelled'),
  (2,'promised','a','2025-01-15 09:00Z','2025-01-16','open'),
  (2,'promised',null,'2025-01-15 11:00Z','2025-01-16','open'),
  (null,'promised','a','2025-01-15 09:00Z','2025-01-16','open'),
  (4,'promised','a','2025-01-15 09:00Z','2025-01-16','open'),
  (5,'promised','a','2025-01-15 09:00Z','2025-01-16','open'),
  (6,'promised','a','2025-01-07 09:00Z','2025-01-16','open'),
  (7,'promised','a','2025-01-15 09:00Z','2025-01-16','kept'),
  (8,'promised','a','2025-01-15 02:30Z','2025-01-16','open'),
  (9,'promised','a','2025-01-15 09:00Z','2025-01-16','open'),
  (null,'no_answer','b','2025-01-15 10:30Z',null,'open')
) f(n,outcome,author,happened_at,promised_on,state)
left join public.installments i on i.sale_id=current_setting('qa.sm.sale')::uuid and i.installment_number=f.n;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_a record; v_b record; v_count integer;
begin
  select * into v_a from public.operator_collection_productivity('2025-01-15','2025-01-15') where user_id=current_setting('qa.productivity.author_a')::uuid;
  select * into v_b from public.operator_collection_productivity('2025-01-15','2025-01-15') where user_id=current_setting('qa.productivity.author_b')::uuid;
  select count(*) into v_count from public.operator_collection_productivity('2025-01-15','2025-01-15');
  if v_count<>2 or v_a.contacts is distinct from 8::bigint or v_a.promises is distinct from 8::bigint
    or v_a.recovered_installments is distinct from 1::bigint or v_a.recovered_cents is distinct from 8000::bigint
    or v_b.active is distinct from false or v_b.contacts is distinct from 2::bigint or v_b.promises is distinct from 1::bigint
    or v_b.recovered_installments is distinct from 1::bigint or v_b.recovered_cents is distinct from 5000::bigint then
    raise exception 'unexpected productivity, attribution or Brasília cutover: % %',v_a,v_b;
  end if;
  begin
    perform public.operator_collection_productivity('2025-01-01','2025-12-31');
    raise exception 'unbounded report was accepted';
  exception when invalid_parameter_value then null; end;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.productivity.author_a'),'aal','aal2')::text,true);
do $$begin
  begin
    perform public.operator_collection_productivity('2025-01-15','2025-01-15');
    raise exception 'finance operator could read peer performance';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
