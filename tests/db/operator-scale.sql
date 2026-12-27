-- requires: store-modules.sql
insert into auth.users(id,email) values ('99000000-0000-4000-8000-000000000070','operator-scale@qa.invalid');
insert into public.user_memberships(user_id,role,operator_role) values ('99000000-0000-4000-8000-000000000070','operator','admin');
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status)
select current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,n,(now() at time zone 'America/Sao_Paulo')::date - n,1000+n,'issued'
from generate_series(1,48) n;
insert into public.cpf_preapprovals(cpf,amount_cents,valid_until)
select lpad(n::text,11,'0'), 100, (now() at time zone 'America/Sao_Paulo')::date + 1 from generate_series(1,1001) n;
insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on,status,paid_at,paid_method)
values (current_setting('qa.sm.store_a')::uuid,'monthly','2024-01-01',2500,'2024-01-05','paid','2024-01-04','manual');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000070","role":"authenticated","aal":"aal2"}',true);
do $$declare
  v jsonb;
  m record;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_overdue_count integer;
  v_overdue_cents bigint;
  v_filtered_count integer;
  v_first_installment integer;
  v_aging_first_count integer;
begin
  select count(*),coalesce(sum(i.amount_cents),0) into v_overdue_count,v_overdue_cents
  from public.installments i
  where i.sale_id=current_setting('qa.sm.sale')::uuid and i.status not in ('paid','cancelled')
    and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today;
  select count(*) into v_filtered_count
  from public.installments i
  where i.sale_id=current_setting('qa.sm.sale')::uuid and i.status not in ('paid','cancelled')
    and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today
    and v_today-private.collection_effective_due_on(i.due_on) between 1 and 7;
  select i.installment_number into v_first_installment
  from public.installments i
  where i.sale_id=current_setting('qa.sm.sale')::uuid and i.status not in ('paid','cancelled')
    and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today
    and v_today-private.collection_effective_due_on(i.due_on) between 1 and 7
  order by i.due_on,i.id limit 1;
  select count(*) into v_aging_first_count
  from public.installments i
  where i.sale_id=current_setting('qa.sm.sale')::uuid and i.status not in ('paid','cancelled')
    and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today
    and v_today-private.collection_effective_due_on(i.due_on)<=7;
  v := public.operator_overdue_workbench('Synthetic customer A',current_setting('qa.sm.store_a')::uuid,1,7,1,null);
  if (v->>'total')::int <> v_filtered_count or (v->>'total_count')::int <> v_overdue_count
    or (v->>'total_cents')::bigint <> v_overdue_cents
    or jsonb_array_length(v->'items') <> least(v_filtered_count,50)
    or v->'items'->0->>'installment_number' <> v_first_installment::text
    or (v->'aging'->0->>'count')::int <> v_aging_first_count then
    raise exception 'overdue bucket or portfolio is incomplete: %', v;
  end if;
  v := public.operator_preapproval_summary();
  if (v->>'active_count')::int <> 1001 or (v->>'active_cents')::int <> 100100 then
    raise exception 'preapproval summary used a partial dataset: %', v;
  end if;
  select * into strict m from public.operator_store_directory_metrics(array[current_setting('qa.sm.store_a')::uuid], current_date - 30);
  if m.open_cents <> 49176 or m.overdue_cents <> 49176 then raise exception 'store balance incomplete: %', m; end if;
  select * into strict m from public.operator_fee_months('2024-01-01','2024-06-01');
  if m.invoice_count <> 1 or m.paid_count <> 1 or m.paid_cents <> 2500 then raise exception 'incorrect invoice rollup: %', m; end if;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
do $$begin
  begin perform public.operator_overdue_workbench('',null,1,null,1,null);raise exception 'store read operator scope';exception when insufficient_privilege then null;end;
  begin perform public.operator_preapproval_summary();raise exception 'store read operator preapprovals';exception when insufficient_privilege then null;end;
end$$;
reset role;

update public.installments
set status = case when installment_number <= 3 then 'paid' else 'issued' end,
  paid_at = case when installment_number <= 3 then now() else null end,
  due_on = case when installment_number = 4 then (now() at time zone 'America/Sao_Paulo')::date - 1
                else (now() at time zone 'America/Sao_Paulo')::date + 1 end
where sale_id = current_setting('qa.sm.sale')::uuid;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000070","role":"authenticated","aal":"aal2"}',true);
do $$begin
  if exists (select 1 from public.operator_preapproval_candidates() where id = current_setting('qa.sm.customer_a')::uuid) then
    raise exception 'candidate has an unpaid installment past its due date';
  end if;
end$$;
reset role;
update public.installments
set due_on = (now() at time zone 'America/Sao_Paulo')::date + 1
where sale_id = current_setting('qa.sm.sale')::uuid and installment_number = 4;
set local role authenticated;
do $$begin
  if not exists (select 1 from public.operator_preapproval_candidates() where id = current_setting('qa.sm.customer_a')::uuid) then
    raise exception 'customer with three paid installments missing from candidates';
  end if;
end$$;
reset role;
