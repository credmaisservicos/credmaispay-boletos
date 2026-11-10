-- Run after migration147 inside BEGIN ISOLATION LEVEL REPEATABLE READ; always ROLLBACK.
-- Synthetic fixtures only. No provider requests or persistent financial changes.
select set_config('qa.mc.store',gen_random_uuid()::text,true);
select set_config('qa.mc.other_store',gen_random_uuid()::text,true);
select set_config('qa.mc.operator',gen_random_uuid()::text,true);
select set_config('qa.mc.admin',gen_random_uuid()::text,true);
select set_config('qa.mc.other_admin',gen_random_uuid()::text,true);
select set_config('qa.mc.seller',gen_random_uuid()::text,true);
select set_config('qa.mc.inactive',gen_random_uuid()::text,true);
select set_config('qa.mc.cashier',gen_random_uuid()::text,true);
select set_config('qa.mc.customer',gen_random_uuid()::text,true);
select set_config('qa.mc.other_customer',gen_random_uuid()::text,true);
select set_config('qa.mc.base_total',(select count(*)::text from private.reconciliation_items()),true);
select set_config('qa.mc.base_unknown',(select count(*)::text from private.reconciliation_items() where kind='unknown_charge'),true);
insert into auth.users(id,email)
 select current_setting('qa.mc.'||k)::uuid,current_setting('qa.mc.'||k)||'@example.invalid'
 from unnest(array['operator','admin','other_admin','seller','inactive','cashier'])k;
insert into public.stores(id,name,slug,staff_sees_own_only) values
 (current_setting('qa.mc.store')::uuid,'Module QA same name','qa-mc-'||current_setting('qa.mc.store'),true),
 (current_setting('qa.mc.other_store')::uuid,'Module QA same name','qa-mc-'||current_setting('qa.mc.other_store'),true);
insert into public.user_memberships(user_id,store_id,role,operator_role,staff_profile,active) values
 (current_setting('qa.mc.operator')::uuid,null,'operator','admin',null,true),
 (current_setting('qa.mc.admin')::uuid,current_setting('qa.mc.store')::uuid,'store_admin',null,null,true),
 (current_setting('qa.mc.other_admin')::uuid,current_setting('qa.mc.other_store')::uuid,'store_admin',null,null,true),
 (current_setting('qa.mc.seller')::uuid,current_setting('qa.mc.store')::uuid,'store_staff',null,'vendedor',true),
 (current_setting('qa.mc.inactive')::uuid,current_setting('qa.mc.store')::uuid,'store_staff',null,'vendedor',false),
 (current_setting('qa.mc.cashier')::uuid,current_setting('qa.mc.store')::uuid,'store_staff',null,'caixa',true);
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.mc.customer')::uuid,current_setting('qa.mc.store')::uuid,'Module own customer','19100000041','11900000041','own@example.invalid',current_setting('qa.mc.seller')::uuid),
 (current_setting('qa.mc.other_customer')::uuid,current_setting('qa.mc.other_store')::uuid,'Module foreign customer','19100000042','11900000042','foreign@example.invalid',current_setting('qa.mc.other_admin')::uuid);
insert into public.store_quotations(store_id,customer_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,created_by)
 select store_id,id,gen_random_uuid(),'Module contact',10000,0,1,'monthly',current_date+7,current_date,created_by
 from public.customers where id in(current_setting('qa.mc.customer')::uuid,current_setting('qa.mc.other_customer')::uuid);
insert into public.customer_purchase_interests(store_id,cpf,request_key,contact_name,contact_phone,description,amount_cents,entry_cents,installment_count,payment_frequency)
 select store_id,cpf,gen_random_uuid(),full_name,phone,'Module interest',10000,0,1,'monthly'
 from public.customers where id in(current_setting('qa.mc.customer')::uuid,current_setting('qa.mc.other_customer')::uuid);
insert into public.store_goals(store_id,month,user_id,target_cents,created_by)
 values(current_setting('qa.mc.store')::uuid,date_trunc('month',current_date)::date,current_setting('qa.mc.inactive')::uuid,10000,current_setting('qa.mc.admin')::uuid);
insert into public.provider_webhook_events(provider,event_id,received_at,outcome,charge_id,amount_cents)
 select 'asaas','qa-mc-'||current_setting('qa.mc.store')||'-'||n,'2099-01-01T00:00:00Z',
 case when n<=225 then 'unknown_charge' else 'amount_below_charge' end,
 'qa-mc-'||current_setting('qa.mc.store')||'-'||n,100 from generate_series(1,227)n;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.mc.operator'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare a jsonb;b jsonb;c jsonb;v_count integer;begin
 a:=public.operator_reconciliation_page('unknown_charge',1);
 b:=public.operator_reconciliation_page('unknown_charge',2);
 c:=public.operator_reconciliation_page('unknown_charge',3);
 if (a->>'count')::integer<>current_setting('qa.mc.base_unknown')::integer+225
  or jsonb_array_length(a->'items')<>100 or jsonb_array_length(b->'items')<>100 then raise exception 'filtered count or page size incorrect';end if;
 if exists(select 1 from jsonb_array_elements(a->'items')x join jsonb_array_elements(b->'items')y on x->>'ref'=y->>'ref') then raise exception 'equal timestamps duplicated page boundaries';end if;
 select count(*) into v_count from jsonb_array_elements((a->'items')||(b->'items')||(c->'items'))x
  where x->>'charge_id' like 'qa-mc-'||current_setting('qa.mc.store')||'-%';
 if v_count<>225 then raise exception 'exceptions beyond row 200 were truncated: %',v_count;end if;
 if a<>public.operator_reconciliation_page('unknown_charge',1) then raise exception 'page ordering is unstable';end if;
 if (public.operator_reconciliation_page()->>'count')::integer<>current_setting('qa.mc.base_total')::integer+227 then raise exception 'all-types total incorrect';end if;
 a:=public.operator_reconciliation_page('unknown_charge',1000000);
 if jsonb_array_length(a->'items') not between 1 and 100 or (a->>'page')::integer<>ceil((a->>'count')::numeric/100)::integer then raise exception 'last page was not clamped';end if;
 begin perform public.operator_reconciliation_page('bogus',1);raise exception 'unknown filter accepted';exception when invalid_parameter_value then null;end;
 begin perform public.operator_reconciliation_page(null,0);raise exception 'zero page accepted';exception when invalid_parameter_value then null;end;
 select count(*) into v_count from jsonb_array_elements(public.operator_insights(30)->'by_store')x
  where x->>'store_id' in(current_setting('qa.mc.store'),current_setting('qa.mc.other_store'));
 if v_count<>2 then raise exception 'same-name stores lost distinct identifiers';end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.mc.admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 begin perform public.operator_reconciliation_page();raise exception 'store accessed reconciliation';exception when insufficient_privilege then null;end;
 begin perform public.operator_insights(30);raise exception 'store accessed insights';exception when insufficient_privilege then null;end;
 p:=public.store_agenda_page();
 if (p->>'count')::integer<>3 then raise exception 'foreign store appeared in agenda';end if;
 if exists(select 1 from jsonb_array_elements(p->'items')x where x->>'phone' is distinct from '11900000041') then raise exception 'phone not returned from authorized customer';end if;
 if not exists(select 1 from public.store_team_performance(current_date-30,current_date) where user_id=current_setting('qa.mc.inactive')::uuid) then raise exception 'inactive historical seller disappeared';end if;
 if not exists(select 1 from public.store_goals where user_id=current_setting('qa.mc.inactive')::uuid) then raise exception 'inactive historical goal disappeared';end if;
 insert into public.store_goals(store_id,month,user_id,target_cents,created_by)
 values(current_setting('qa.mc.store')::uuid,date_trunc('month',current_date)::date,current_setting('qa.mc.seller')::uuid,20000,current_setting('qa.mc.admin')::uuid);
 update public.store_goals set target_cents=25000 where store_id=current_setting('qa.mc.store')::uuid and user_id=current_setting('qa.mc.seller')::uuid;
 if not found or not exists(select 1 from public.store_goals where store_id=current_setting('qa.mc.store')::uuid and user_id=current_setting('qa.mc.seller')::uuid and target_cents=25000) then raise exception 'legitimate target amount update denied';end if;
 begin
  update public.store_goals set user_id=current_setting('qa.mc.inactive')::uuid where store_id=current_setting('qa.mc.store')::uuid and user_id=current_setting('qa.mc.seller')::uuid;
  raise exception 'REST PATCH retargeted goal to inactive member';
 exception when insufficient_privilege then null;end;
 begin
  update public.store_goals set user_id=current_setting('qa.mc.other_admin')::uuid where store_id=current_setting('qa.mc.store')::uuid and user_id=current_setting('qa.mc.seller')::uuid;
  raise exception 'REST PATCH retargeted goal to foreign member';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.store_goals(store_id,month,user_id,target_cents,created_by)
  values(current_setting('qa.mc.store')::uuid,(date_trunc('month',current_date)+interval '1 month')::date,current_setting('qa.mc.inactive')::uuid,20000,current_setting('qa.mc.admin')::uuid);
  raise exception 'inactive member received a new goal';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.store_goals(store_id,month,user_id,target_cents,created_by)
  values(current_setting('qa.mc.store')::uuid,date_trunc('month',current_date)::date,current_setting('qa.mc.other_admin')::uuid,20000,current_setting('qa.mc.admin')::uuid);
  raise exception 'foreign member received a goal';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.mc.seller'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare p jsonb;begin
 p:=public.store_agenda_page();
 if (p->>'count')::integer<>3 or exists(select 1 from jsonb_array_elements(p->'items')x where x->>'phone' is distinct from '11900000041') then raise exception 'seller phone isolation failed';end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.mc.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin begin perform public.store_agenda_page();raise exception 'cashier read agenda phones';exception when insufficient_privilege then null;end;end$$;
reset role;
select set_config('request.jwt.claims','{}',true);
set local role anon;
do $$begin begin perform public.operator_reconciliation_page();raise exception 'anonymous read exceptions';exception when insufficient_privilege then null;end;end$$;
reset role;
