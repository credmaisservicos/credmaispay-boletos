-- requires: store-delivery-isolation.sql
insert into auth.users(id, email)
values ('99000000-0000-4000-8000-000000000082', 'billing-agenda@qa.invalid');
insert into public.user_memberships(user_id, role, operator_role)
values ('99000000-0000-4000-8000-000000000082', 'operator', 'analyst');

-- More than 1,000 rows in one bucket reproduces the old response cap.
with apps as (
  insert into public.applications (
    request_key, store_id, customer_id, proposed_sale_amount_cents, proposed_entry_cents,
    proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at
  )
  select gen_random_uuid(), current_setting('qa.delivery.store_a')::uuid, current_setting('qa.delivery.customer_a')::uuid,
    10000, 0, 10, 1000, current_date + 200, current_setting('qa.delivery.user_a')::uuid, now()
  from generate_series(1, 105)
  returning id, store_id, created_by
), sales as (
  insert into public.sales (store_id, application_id, sale_amount_cents, entry_cents,
    installment_count, installment_cents, total_installments_cents, created_by)
  select store_id, id, 10000, 0, 10, 1000, 10000, created_by from apps
  returning id, store_id
), installments as (
  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  select s.store_id, s.id, n, current_date + 200, 1000
  from sales s cross join generate_series(1, 10) n
  returning id, store_id, due_on
)
insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on, status, reminder_kind, updated_at)
select i.store_id, i.id, j.channel, i.due_on, j.status, 'due', now()
from installments i cross join (values ('email', 'scheduled'), ('whatsapp', 'sent')) j(channel, status);

with installments as (
  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents, status, paid_at)
  select current_setting('qa.delivery.store_b')::uuid, current_setting('qa.delivery.sale_b')::uuid,
    i.number, current_date + i.days, i.cents, i.status, case when i.status = 'paid' then now() end
  from (values (1, 200, 200, 'scheduled'), (2, 234, 300, 'issued'), (3, 235, 400, 'scheduled'),
    (4, 201, 500, 'paid'), (5, 202, 600, 'cancelled'), (6, 199, 700, 'scheduled')) i(number, days, cents, status)
  returning id, store_id, due_on, installment_number
)
insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on, status, reminder_kind, updated_at)
select store_id, id, 'email', due_on, 'failed', 'due',
  now() - case installment_number when 1 then interval '168 hours' else interval '169 hours' end
from installments where installment_number in (1, 2);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"99000000-0000-4000-8000-000000000082","role":"authenticated","aal":"aal2"}', true);
do $$
declare
  v_shop_a uuid := current_setting('qa.delivery.store_a')::uuid;
  v_from date := current_date + 200;
begin
  if not exists (select 1 from public.operator_billing_agenda(v_from, v_shop_a)
                 where due_on = v_from and installment_count = 1050 and amount_cents = 1050000)
    or (select count(*) from public.operator_billing_agenda(v_from, v_shop_a)) <> 1
    or not exists (select 1 from public.operator_billing_agenda(v_from)
                   where due_on = v_from and installment_count = 1051 and amount_cents = 1050200)
    or not exists (select 1 from public.operator_billing_agenda(v_from) where due_on = v_from + 34 and amount_cents = 300)
    or (select count(*) from public.operator_billing_agenda(v_from)) <> 2 then
    raise exception 'agenda lost rows or included closed installments, the wrong store or dates';
  end if;

  if (select total from public.operator_billing_reminder_totals() where metric = 'scheduled' and dimension = 'due') is distinct from 1050::bigint
    or (select total from public.operator_billing_reminder_totals() where metric = 'sent' and dimension = 'whatsapp') is distinct from 1050::bigint
    or (select total from public.operator_billing_reminder_totals() where metric = 'failed' and dimension = 'email') is distinct from 1::bigint then
    raise exception 'reminder totals lost rows, grouped distinct statuses/channels or used the wrong time window';
  end if;
end;
$$;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.delivery.user_a'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
do $$
begin
  begin
    perform public.operator_billing_agenda(current_date, current_setting('qa.delivery.store_b')::uuid);
    raise exception 'store session reached the operator agenda';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operator_billing_reminder_totals();
    raise exception 'store session reached all reminder totals';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"99000000-0000-4000-8000-000000000082","role":"authenticated","aal":"aal1"}', true);
do $$
begin
  begin
    perform public.operator_billing_agenda(current_date);
    raise exception 'operator without second factor reached the agenda';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operator_billing_reminder_totals();
    raise exception 'operator without second factor reached the reminder totals';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
begin
  if has_function_privilege('anon', 'public.operator_billing_agenda(date,uuid)', 'execute')
    or has_function_privilege('anon', 'public.operator_billing_reminder_totals()', 'execute') then
    raise exception 'operator reporting granted to anonymous API clients';
  end if;
end;
$$;
