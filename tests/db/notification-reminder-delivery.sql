-- requires: store-delivery-isolation.sql
-- Simulated delivery state and notification scheduling. No provider or recipient is contacted.
create or replace function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql immutable strict set search_path='' as $$ select true $$;

do $$
declare
  v_sale uuid := current_setting('qa.delivery.sale_a')::uuid;
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_user uuid := current_setting('qa.delivery.user_a')::uuid;
  v_installment uuid := gen_random_uuid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_days integer;
  v_token_hash text := repeat('a', 64);
  v_new_hash text := repeat('b', 64);
  v_claim jsonb;
  v_whatsapp jsonb;
  v_new jsonb;
begin
  update public.stores set billing_start_on = current_date + 30 where id = v_store;
  insert into public.customer_portal_links(store_id, sale_id, token_hash, created_by, expires_at)
  values(v_store, v_sale, v_token_hash, v_user, now() + interval '1 day');
  perform set_config('request.jwt.claims',
    jsonb_build_object('aal', 'aal2', 'sub', v_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_claim := public.claim_sale_link_delivery(v_sale, 'email', v_token_hash);
  v_whatsapp := public.claim_sale_link_delivery(v_sale, 'whatsapp', v_token_hash);
  if v_claim->>'status' is distinct from 'reserved' or v_whatsapp->>'status' is distinct from 'reserved'
    or v_claim->>'delivery_id' = v_whatsapp->>'delivery_id'
    or (public.claim_sale_link_delivery(v_sale, 'email', v_token_hash) ? 'delivery_token') then
    raise exception 'welcome delivery key ignored a channel or allowed a repeat reservation';
  end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  if not public.begin_operational_delivery((v_claim->>'delivery_id')::uuid, (v_claim->>'delivery_token')::uuid)
    or not public.begin_operational_delivery((v_whatsapp->>'delivery_id')::uuid, (v_whatsapp->>'delivery_token')::uuid) then
    raise exception 'welcome delivery failed to acquire its lease';
  end if;
  if not public.finish_operational_delivery((v_claim->>'delivery_id')::uuid, (v_claim->>'delivery_token')::uuid,
    'sent', '{"email":"accepted","whatsapp":"skipped"}', null)
    or not public.finish_operational_delivery((v_whatsapp->>'delivery_id')::uuid, (v_whatsapp->>'delivery_token')::uuid,
    'unknown', '{"email":"skipped","whatsapp":"unknown"}', 'provider_unknown') then
    raise exception 'welcome delivery status could not be recorded independently';
  end if;
  reset role;
  perform set_config('request.jwt.claims', jsonb_build_object('aal', 'aal2', 'sub', v_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.claim_sale_link_delivery(v_sale, 'email', v_token_hash)->>'status' is distinct from 'sent'
    or public.claim_sale_link_delivery(v_sale, 'whatsapp', v_token_hash)->>'status' is distinct from 'unknown' then
    raise exception 'a repeated channel tried to send after acceptance or an unclear result';
  end if;
  reset role;
  update public.customer_portal_links set revoked_at = now() where token_hash = v_token_hash;
  insert into public.customer_portal_links(store_id, sale_id, token_hash, created_by, expires_at)
  values(v_store, v_sale, v_new_hash, v_user, now() + interval '1 day');
  set local role authenticated;
  v_new := public.claim_sale_link_delivery(v_sale, 'email', v_new_hash);
  if v_new->>'status' is distinct from 'reserved' or v_new->>'delivery_id' = v_claim->>'delivery_id'
    or public.claim_sale_link_delivery(v_sale, 'whatsapp', v_token_hash)->>'status' is distinct from 'closed' then
    raise exception 'link reissue reused the old delivery or accepted a revoked link';
  end if;
  reset role;
  if exists (select 1 from public.contract_reminders where sale_id = v_sale) then
    raise exception 'manual link delivery used the automatic reminder budget';
  end if;

  select min(n) into v_days from generate_series(5,20) n where private.collection_effective_due_on(v_today-n)=v_today-n;
  update public.platform_settings set overdue_reminder_days = array[1,3,v_days] where singleton;
  insert into public.installments (id, store_id, sale_id, installment_number, due_on, amount_cents, status, boleto_url)
  values (v_installment, v_store, v_sale, 1, v_today - v_days, 10000, 'issued', 'https://boleto.example.invalid/qa');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  perform public.schedule_overdue_reminders(false);
  reset role;
  update public.platform_settings set overdue_reminder_days = array[4,v_days] where singleton;
  set local role service_role;
  perform public.schedule_overdue_reminders(false);
  if (select count(*) from public.claim_due_notification_jobs(array['email','whatsapp'], 25, false) jobs
    where jobs.job_id in (select j.id from public.notification_jobs j where j.installment_id = v_installment)
      and jobs.reminder_kind = ('overdue_' || v_days) and jobs.reminder_stage = 3) <> 2 then
    raise exception 'a policy change altered the existing template stage';
  end if;
  reset role;

  -- Early reminders: the configured days before plus the day before the due date.
  update public.platform_settings set reminder_days_before = 3 where singleton;
  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents, status, boleto_url) values
    (v_store, v_sale, 2, v_today + 1, 10000, 'issued', 'https://boleto.example.invalid/qa-2'),
    (v_store, v_sale, 3, v_today + 3, 10000, 'issued', 'https://boleto.example.invalid/qa-3');
  set local role service_role;
  perform public.schedule_overdue_reminders(false);
  reset role;
  if (select count(*) from public.notification_jobs j join public.installments i on i.id = j.installment_id
      where i.sale_id = v_sale and i.installment_number = 2 and j.reminder_kind = 'before_1') <> 2
    or (select count(*) from public.notification_jobs j join public.installments i on i.id = j.installment_id
      where i.sale_id = v_sale and i.installment_number = 3 and j.reminder_kind = 'before_3') <> 2 then
    raise exception 'the day-before and configured early reminders were not both scheduled';
  end if;
end;
$$;
