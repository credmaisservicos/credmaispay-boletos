-- requires: field-goal-results.sql

update public.field_agents set active=true,coordinator_id=(select id from qa_fg_ids where key='coord')
where user_id=(select id from qa_fg_ids where key='seller');

insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at,paid_amount_cents)
select s.store_id,s.id,1,'2026-06-14',10000,case when f.key='before' then 'paid' else 'issued' end,
  case when f.key='before' then '2026-06-16T13:00:00Z'::timestamptz end,case when f.key='before' then 10000 end
from public.sales s join qa_fg_ids f on f.id=s.application_id and f.key in ('app1','before');

with new_agreement as (
  insert into public.agreements(store_id,sale_id,status,original_cents,late_charges_cents,discount_cents,total_cents,
    installment_count,store_share_cents,created_by)
  select s.store_id,s.id,'active',10000,0,0,10000,1,0,s.created_by
  from public.sales s join qa_fg_ids f on f.id=s.application_id and f.key='app1'
  returning id,sale_id,store_id
), moved as (
  update public.installments i set agreement_id=a.id from new_agreement a where i.sale_id=a.sale_id returning i.id
)
insert into public.agreement_installments(agreement_id,store_id,number,due_on,amount_cents,status)
select id,store_id,1,'2026-06-20',10000,'open' from new_agreement;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='coord'),'aal','aal2')::text,true);
set local role authenticated;
select public.field_save_goal_targets((select id from qa_fg_ids where key='seller'),'2026-06-01',2,4,1,30000,6000);
-- A legacy writer may still set the counts and cannot clear the new targets accidentally.
select public.field_save_goal((select id from qa_fg_ids where key='seller'),'2026-06-01',3,4,1);
do $$declare v_seller uuid := (select id from qa_fg_ids where key='seller'); v_row jsonb; begin
  select f into v_row from jsonb_array_elements(public.field_goal_results('2026-06-01')->'items') f where f->>'seller_id'=v_seller::text;
  if v_row->>'sales_target_cents' is distinct from '30000' or v_row->>'max_delinquency_bps' is distinct from '6000'
    or v_row->>'sales_cents' is distinct from '20000' or v_row->>'due_installments' is distinct from '2'
    or v_row->>'overdue_installments' is distinct from '1' or v_row->>'delinquency_bps' is distinct from '5000'
    or v_row->>'visits' is distinct from '3' then raise exception 'mismatched goals or portfolio: %',v_row; end if;
  select f into v_row from jsonb_array_elements(public.field_goal_results('2026-07-01')->'items') f where f->>'seller_id'=v_seller::text;
  if v_row->>'delinquency_bps' is not null or v_row->>'due_installments' is distinct from '0' then
    raise exception 'a period without due installments produced a rate: %',v_row;
  end if;
  begin
    perform public.field_save_goal_targets(v_seller,'2026-06-01',2,4,1,30000,10001);
    raise exception 'invalid quality target accepted';
  exception when check_violation then null; end;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_seller uuid := (select id from qa_fg_ids where key='seller'); begin
  begin
    perform public.field_save_goal_targets(v_seller,'2026-06-01',0,0,0,null,0);
    raise exception 'seller changed targets without coordinator authorization';
  exception when insufficient_privilege then null; end;
  if public.field_goal_results('2026-06-01') #>> '{items,0,delinquency_bps}' is distinct from '5000' then
    raise exception 'seller cannot view their own quality result';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='other'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if exists(select from jsonb_array_elements(public.field_goal_results('2026-06-01')->'items') f
    where f->>'seller_id'=(select id::text from qa_fg_ids where key='seller') or (f->>'due_installments')::int<>0) then
    raise exception 'another team saw the portfolio or the targets';
  end if;
end $$;
reset role;
