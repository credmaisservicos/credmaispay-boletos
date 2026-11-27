-- Run in the isolated SQL suite after all migrations; the runner rolls back every fixture.
-- This fixture tests delivery state. automatic-collection-hours.sql exercises the actual calendar.
create or replace function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql stable strict set search_path = '' as $$ select true $$;

do $$declare k text; begin
  for k in select unnest(array['user','store','customer','opted_customer','application','sale','installment','stuck_installment']) loop
    perform set_config('qa.notice.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.notice.user')::uuid,current_setting('qa.notice.user')||'@example.invalid');
insert into public.stores(id,name,slug,billing_start_on)
values(current_setting('qa.notice.store')::uuid,'Notice QA','notice-qa-'||current_setting('qa.notice.store'),current_date+30);
insert into public.user_memberships(user_id,store_id,role)
values(current_setting('qa.notice.user')::uuid,current_setting('qa.notice.store')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.notice.customer')::uuid,current_setting('qa.notice.store')::uuid,'Notice QA','99100000001','11900000001','notice@example.invalid',current_setting('qa.notice.user')::uuid),
  (current_setting('qa.notice.opted_customer')::uuid,current_setting('qa.notice.store')::uuid,'Opted QA','99100000002','11900000002','opted@example.invalid',current_setting('qa.notice.user')::uuid);
insert into public.push_subscriptions(endpoint,p256dh,auth,customer_cpf,area)
values
  ('https://push.example.invalid/'||current_setting('qa.notice.customer'),repeat('p',40),repeat('a',10),'99100000001','customer'),
  ('https://push.example.invalid/'||current_setting('qa.notice.opted_customer'),repeat('q',40),repeat('b',10),'99100000002','customer');
insert into public.contact_optouts(cpf,channel,reason) values('99100000002','all','qa');
insert into public.customer_notices(id,cpf,kind,details) values
  (gen_random_uuid(),'99100000001','preapproval','{"amount_cents":10000}'::jsonb),
  (gen_random_uuid(),'99100000002','preapproval','{"amount_cents":10000}'::jsonb);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.notice.application')::uuid,gen_random_uuid(),current_setting('qa.notice.store')::uuid,current_setting('qa.notice.customer')::uuid,10000,1,10000,(now() at time zone 'America/Sao_Paulo')::date+3,current_setting('qa.notice.user')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.notice.sale')::uuid,current_setting('qa.notice.store')::uuid,current_setting('qa.notice.application')::uuid,10000,0,1,10000,10000,current_setting('qa.notice.user')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status)
values(current_setting('qa.notice.installment')::uuid,current_setting('qa.notice.store')::uuid,current_setting('qa.notice.sale')::uuid,1,(now() at time zone 'America/Sao_Paulo')::date+3,10000,'scheduled');

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare v_notice uuid; v_count integer; v_row record; begin
  select id into v_notice from public.customer_notices where cpf='99100000001';
  select count(*) into v_count from public.claim_customer_notices(100) where id=v_notice;
  if v_count<>1 or (select count(*) from public.customer_notice_deliveries where notice_id=v_notice and status='sending')<>2 then
    raise exception 'expected separate eligible push and WhatsApp claims';
  end if;
  if (select delivered_at from public.customer_notices where id=v_notice) is not null then raise exception 'notice marked delivered before provider outcome'; end if;
  if not public.finish_customer_notice_delivery(v_notice,'push','sent',null) then raise exception 'push completion not saved'; end if;
  if not public.finish_customer_notice_delivery(v_notice,'whatsapp','retry','whatsapp_rejected') then raise exception 'explicit WhatsApp failure not saved'; end if;
  update public.customer_notice_deliveries set next_attempt_at=now()-interval '1 second' where notice_id=v_notice and channel='whatsapp';
  select count(*) into v_count from public.claim_customer_notices(100) where id=v_notice and whatsapp_phone is not null and push is false;
  if v_count<>1 then raise exception 'explicit failure was not retried'; end if;
  if not public.finish_customer_notice_delivery(v_notice,'whatsapp','unknown','whatsapp_unknown') then raise exception 'unknown WhatsApp result not saved'; end if;
  if exists(select 1 from public.claim_customer_notices(100) where id=v_notice) then raise exception 'unknown channel outcome was reclaimed'; end if;
  if exists(select 1 from public.claim_customer_notices(100) where cpf='99100000002') then raise exception 'contact opt-out was ignored'; end if;

  select * into v_row from public.claim_push_due_reminder_jobs(200) where installment_id=current_setting('qa.notice.installment')::uuid;
  if not found then raise exception 'due reminder was not claimed'; end if;
  if (select status from public.push_due_reminders where installment_id=v_row.installment_id and kind=v_row.kind)<>'sending' then raise exception 'due reminder not marked sending'; end if;
  if not public.finish_push_due_reminder(v_row.installment_id,v_row.kind,'retry','webpush_rejected') then raise exception 'explicit push failure not saved'; end if;
  update public.push_due_reminders set next_attempt_at=now()-interval '1 second' where installment_id=v_row.installment_id and kind=v_row.kind;
  select * into v_row from public.claim_push_due_reminder_jobs(200) where installment_id=current_setting('qa.notice.installment')::uuid;
  if not found then raise exception 'explicit push failure was not retried'; end if;
  if not public.finish_push_due_reminder(v_row.installment_id,v_row.kind,'unknown','push_result_unknown') then raise exception 'unknown push result not saved'; end if;
  if exists(select 1 from public.claim_push_due_reminder_jobs(200) where installment_id=current_setting('qa.notice.installment')::uuid) then raise exception 'unknown due push was reclaimed'; end if;

  insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status)
  values(current_setting('qa.notice.stuck_installment')::uuid,current_setting('qa.notice.store')::uuid,current_setting('qa.notice.sale')::uuid,2,(now() at time zone 'America/Sao_Paulo')::date+3,10000,'scheduled');
  select * into v_row from public.claim_push_due_reminder_jobs(200) where installment_id=current_setting('qa.notice.stuck_installment')::uuid;
  if not found then raise exception 'second due reminder was not claimed'; end if;
  update public.push_due_reminders set claimed_at=now()-interval '2 hours' where installment_id=v_row.installment_id and kind=v_row.kind;
  perform public.claim_push_due_reminder_jobs(200);
  if (select status from public.push_due_reminders where installment_id=v_row.installment_id and kind=v_row.kind)<>'unknown' then raise exception 'stale in-flight push not marked unknown'; end if;
  if (select item_count from public.system_health() where check_key='push_due_failed')<1 then raise exception 'health omitted failed or unknown push due items'; end if;
end$$;
reset role;
