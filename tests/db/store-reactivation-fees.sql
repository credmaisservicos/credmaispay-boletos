-- requires: asaas-charge-recovery.sql
select set_config('qa.fee.reactivated',gen_random_uuid()::text,true);
select set_config('qa.fee.admin',gen_random_uuid()::text,true);
insert into auth.users(id,email) values(current_setting('qa.fee.admin')::uuid,'fee-reactivation-admin@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.fee.admin')::uuid,'operator','admin');
insert into public.stores(id,name,slug,billing_start_on,monthly_fee_cents,setup_fee_cents)
values(current_setting('qa.fee.reactivated')::uuid,'Reactivation QA','reactivation-qa-'||current_setting('qa.fee.reactivated'),
  ((now() at time zone 'America/Sao_Paulo')::date-interval '3 months')::date,5000,0);

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.fee.admin'),'aal','aal2')::text,true);
set local role authenticated;
select public.set_store_active_reason(current_setting('qa.fee.reactivated')::uuid,false,'Suspensão QA de teste');
select public.set_store_active_reason(current_setting('qa.fee.reactivated')::uuid,true,'Reativação QA');
reset role;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.generate_monthly_fees();
select public.generate_monthly_fees();
reset role;
do $$
declare v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if exists(select 1 from public.store_fees where kind='monthly' and store_id=current_setting('qa.fee.reactivated')::uuid and reference_month<v_today) then
    raise exception 'reactivation billed an inactive month';
  end if;
end;
$$;

-- Historical anomaly that predates the fix. It must be reviewable, without reversing the debt.
insert into public.audit_events(store_id,event_type,details,created_at) values
  (current_setting('qa.fee.reactivated')::uuid,'store.status_changed','{"active":false}',now()-interval '80 days'),
  (current_setting('qa.fee.reactivated')::uuid,'store.status_changed','{"active":false}',now()-interval '70 days'),
  (current_setting('qa.fee.reactivated')::uuid,'store.status_changed','{"active":true}',now()-interval '20 days');
insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on)
values(current_setting('qa.fee.reactivated')::uuid,'monthly',(now() at time zone 'America/Sao_Paulo')::date-50,5000,(now() at time zone 'America/Sao_Paulo')::date-50);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.asaas.finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare v jsonb:=public.operator_inactive_monthly_fees(1);
begin
  if v->>'count' is distinct from '1' or v->'items'->0->>'store_id' is distinct from current_setting('qa.fee.reactivated') then
    raise exception 'historical monthly fee missing from manual review: %',v;
  end if;
end;
$$;
reset role;
