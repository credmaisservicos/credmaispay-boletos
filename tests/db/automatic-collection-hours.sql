-- requires: store-delivery-isolation.sql
do $$
begin
  if private.automatic_collection_open('2026-11-26 10:59:59+00'::timestamptz)
    or not private.automatic_collection_open('2026-11-26 11:00:00+00'::timestamptz)
    or not private.automatic_collection_open('2026-11-26 22:59:59+00'::timestamptz)
    or private.automatic_collection_open('2026-11-26 23:00:00+00'::timestamptz) then
    raise exception 'automatic collection must use 08:00 inclusive and 20:00 exclusive in Brasilia';
  end if;
  if not private.automatic_collection_open('2026-11-28 15:00:00+00'::timestamptz)
    or private.automatic_collection_open('2026-11-29 15:00:00+00'::timestamptz)
    or private.automatic_collection_open('2026-11-20 15:00:00+00'::timestamptz) then
    raise exception 'automatic collection must allow Saturday and pause on Sundays and configured holidays';
  end if;
end;
$$;

do $$
declare
  v_sale uuid := current_setting('qa.delivery.sale_a')::uuid;
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_installment uuid := gen_random_uuid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  update public.sale_contracts set created_at = now() - interval '2 days' where sale_id = v_sale;
  insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status,boleto_url)
    values(v_installment,v_store,v_sale,1,v_today,10000,'issued','https://boleto.example.invalid/calendario');
  insert into public.notification_jobs(store_id,installment_id,channel,scheduled_on,reminder_kind)
    values(v_store,v_installment,'email',v_today,'due') on conflict do nothing;
  insert into public.collection_contacts(store_id,sale_id,installment_id,channel,outcome,promised_on,promise_status)
    values(v_store,v_sale,v_installment,'phone','promised',v_today,'open');
  insert into public.push_subscriptions(endpoint,p256dh,auth,customer_cpf,area)
    select 'https://push.example.invalid/calendario',repeat('k',50),repeat('p',20),c.cpf,'customer'
    from public.customers c where id=current_setting('qa.delivery.customer_a')::uuid;
end;
$$;

create or replace function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql immutable strict set search_path='' as $$ select false $$;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
begin
  if exists(select 1 from public.claim_due_notification_jobs(null,25,false))
    or exists(select 1 from public.claim_contract_deliveries(50))
    or exists(select 1 from public.claim_promise_deliveries(50,false))
    or exists(select 1 from public.claim_push_due_reminder_jobs(10))
    or exists(select 1 from public.claim_push_due_reminders(10)) then
    raise exception 'an out-of-window claim returned customer messages';
  end if;
end;
$$;
reset role;

create or replace function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql immutable strict set search_path='' as $$ select true $$;

set local role service_role;
do $$
begin
  if not exists(select 1 from public.claim_due_notification_jobs(array['email'],25,false))
    or not exists(select 1 from public.claim_contract_deliveries(50))
    or not exists(select 1 from public.claim_promise_deliveries(50,false))
    or not exists(select 1 from public.claim_push_due_reminder_jobs(10)) then
    raise exception 'the same eligible rows must reach each queue when collection opens';
  end if;
end;
$$;
reset role;
