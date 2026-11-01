-- Operator panel features (single CredMaisPay operator): income commitment, attention signals,
-- response target, collection queue of the day, monthly closing, vintage report, store
-- announcements, store health, saved replies, personal tasks, LGPD requests and data export.

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received',
  'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided',
  'announcement.new', 'task.due'
]));

-- Monthly-equivalent factor of an installment frequency.
create or replace function private.monthly_factor(p_frequency text)
returns numeric language sql immutable set search_path = '' as $$
  select case p_frequency when 'weekly' then 52.0 / 12 when 'fortnightly' then 26.0 / 12 else 1 end
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Income commitment (information for the analyst; no automatic decision).
create or replace function public.application_income_commitment(p_application_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_customer public.customers;
  v_proposed numeric;
  v_other numeric;
  v_count bigint;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then return null; end if;
  select * into v_customer from public.customers where id = v_app.customer_id;
  v_proposed := v_app.proposed_installment_cents * private.monthly_factor(v_app.proposed_payment_frequency);
  select coalesce(sum(s.installment_cents * private.monthly_factor(s.payment_frequency)), 0), count(*)
  into v_other, v_count
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and s.status = 'active' and a.id <> v_app.id
    and exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled'));
  return jsonb_build_object(
    'income_cents', v_customer.monthly_income_cents,
    'proposed_monthly_cents', round(v_proposed),
    'other_monthly_cents', round(v_other),
    'other_sales', v_count,
    'ratio', case when coalesce(v_customer.monthly_income_cents, 0) > 0 then round((v_proposed + v_other) / v_customer.monthly_income_cents, 4) end
  );
end; $$;
revoke all on function public.application_income_commitment(uuid) from public, anon;
grant execute on function public.application_income_commitment(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Attention signals: facts for the analyst to check. Never block or score.
create or replace function public.application_attention_signals(p_application_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_customer public.customers;
  v_signals jsonb := '[]'::jsonb;
  v_count bigint;
  v_commitment jsonb;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then return '[]'::jsonb; end if;
  select * into v_customer from public.customers where id = v_app.customer_id;

  select count(distinct cpf) into v_count from public.customers where regexp_replace(phone, '\D', '', 'g') = regexp_replace(v_customer.phone, '\D', '', 'g') and cpf <> v_customer.cpf;
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'phone', 'text', format('O mesmo telefone aparece em %s outro(s) CPF(s).', v_count)); end if;
  if coalesce(v_customer.email, '') <> '' then
    select count(distinct cpf) into v_count from public.customers where lower(email) = lower(v_customer.email) and cpf <> v_customer.cpf;
    if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'email', 'text', format('O mesmo e-mail aparece em %s outro(s) CPF(s).', v_count)); end if;
  end if;
  if coalesce(v_customer.postal_code, '') <> '' and coalesce(v_customer.address_number, '') <> '' then
    select count(distinct cpf) into v_count from public.customers
    where postal_code = v_customer.postal_code and lower(trim(address_number)) = lower(trim(v_customer.address_number)) and cpf <> v_customer.cpf;
    if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'address', 'text', format('O mesmo endereço (CEP e número) aparece em %s outro(s) CPF(s).', v_count)); end if;
  end if;
  select count(distinct a.store_id) into v_count from public.applications a join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and a.id <> v_app.id and a.submitted_at > now() - interval '7 days' and a.store_id <> v_app.store_id;
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'stores', 'text', format('Este CPF pediu crédito em %s outra(s) loja(s) nos últimos 7 dias.', v_count)); end if;
  select count(*) into v_count from public.applications a join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and a.id <> v_app.id and a.status = 'rejected' and a.updated_at > now() - interval '90 days';
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'rejected', 'text', format('%s solicitação(ões) recusada(s) deste CPF nos últimos 90 dias.', v_count)); end if;
  if exists (select 1 from public.cpf_restrictions r where r.cpf = v_customer.cpf and r.removed_at is null) then
    v_signals := v_signals || jsonb_build_object('kind', 'restriction', 'text', 'CPF na lista de restrição da CredMaisPay.');
  end if;
  if v_customer.birth_date is not null and v_customer.birth_date > (current_date - interval '18 years') then
    v_signals := v_signals || jsonb_build_object('kind', 'age', 'text', 'Data de nascimento indica menos de 18 anos.');
  end if;
  v_commitment := public.application_income_commitment(p_application_id);
  if (v_commitment ->> 'ratio')::numeric > 0.3 then
    v_signals := v_signals || jsonb_build_object('kind', 'commitment', 'text', format('Parcelas somam %s%% da renda informada.', round((v_commitment ->> 'ratio')::numeric * 100)));
  end if;
  return v_signals;
end; $$;
revoke all on function public.application_attention_signals(uuid) from public, anon;
grant execute on function public.application_attention_signals(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Response target for the queue (minutes).
alter table public.platform_settings add column response_target_minutes integer not null default 30 check (response_target_minutes between 5 and 1440);
grant select (response_target_minutes) on public.platform_settings to authenticated;
create or replace function public.set_response_target(p_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings set response_target_minutes = p_minutes, updated_by = (select auth.uid()), updated_at = now() where singleton;
end; $$;
revoke all on function public.set_response_target(integer) from public, anon;
grant execute on function public.set_response_target(integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. Collection queue of the day: who to call first.
create or replace function public.collection_queue_today()
returns table (sale_id uuid, application_id uuid, store_name text, customer_name text, phone text, overdue_cents bigint, overdue_count bigint,
  max_days_late integer, last_contact_at timestamptz, promised_on date, broken_promise boolean, priority integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with overdue as (
    select i.sale_id, sum(i.amount_cents)::bigint as cents, count(*) as items, max(v_today - i.due_on) as days
    from public.installments i join public.sales s on s.id = i.sale_id
    where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today
    group by i.sale_id
  ), contact as (
    select distinct on (cc.sale_id) cc.sale_id, cc.created_at, cc.promised_on
    from public.collection_contacts cc order by cc.sale_id, cc.created_at desc
  )
  select o.sale_id, s.application_id, st.name, c.full_name, c.phone, o.cents, o.items, o.days, ct.created_at, ct.promised_on,
    coalesce(ct.promised_on < v_today, false),
    (case when ct.promised_on < v_today then 1000 else 0 end
     + case when ct.promised_on = v_today then 800 else 0 end
     + case when ct.created_at is null then 300 when ct.created_at < now() - interval '3 days' then 200 else 0 end
     + least(o.days, 120) * 3)::integer
  from overdue o
  join public.sales s on s.id = o.sale_id
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = s.store_id
  left join contact ct on ct.sale_id = o.sale_id
  where not (ct.promised_on is not null and ct.promised_on > v_today)
    and not exists (select 1 from public.agreements ag where ag.sale_id = o.sale_id and ag.status = 'active')
  order by 12 desc, o.cents desc
  limit 200;
end; $$;
revoke all on function public.collection_queue_today() from public, anon;
grant execute on function public.collection_queue_today() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 8. Monthly closing.
create or replace function public.monthly_closing(p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if not ((select private.operator_can('finance')) or (select private.operator_can('settings'))) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', date_trunc('month', p_month)::date,
    'installments_cents', (select coalesce(sum(coalesce(paid_amount_cents, amount_cents)), 0) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'installments_count', (select count(*) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'late_charges_cents', (select coalesce(sum(late_charges_cents), 0) from public.installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'entries_cents', (select coalesce(sum(entry_cents), 0) from public.sales where entry_paid_at >= v_from and entry_paid_at < v_to),
    'agreements_cents', (select coalesce(sum(coalesce(paid_amount_cents, amount_cents)), 0) from public.agreement_installments where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'payouts_generated_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where created_at >= v_from and created_at < v_to),
    'commission_cents', (select coalesce(sum(commission_cents), 0) from public.store_payouts where created_at >= v_from and created_at < v_to),
    'payouts_completed_cents', (select coalesce(sum(amount_cents), 0) from public.store_payouts where completed_at >= v_from and completed_at < v_to and status = 'completed'),
    'fees_cents', (select coalesce(sum(amount_cents), 0) from public.store_fees where paid_at >= v_from and paid_at < v_to and status = 'paid'),
    'sales_count', (select count(*) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'sales_cents', (select coalesce(sum(sale_amount_cents), 0) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'financed_cents', (select coalesce(sum(total_installments_cents), 0) from public.sales where created_at >= v_from and created_at < v_to and status <> 'cancelled'),
    'overdue_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id
      where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on <= v_end and i.due_on < (now() at time zone 'America/Sao_Paulo')::date),
    'open_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales s on s.id = i.sale_id
      where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null)
  );
end; $$;
revoke all on function public.monthly_closing(date) from public, anon;
grant execute on function public.monthly_closing(date) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 9. Vintage: share of each sale month's installments that got 30/60/90+ days late.
create or replace function public.vintage_report(p_store_id uuid default null)
returns table (month date, sales bigint, financed_cents bigint, late30_cents bigint, late60_cents bigint, late90_cents bigint, paid_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with items as (
    select date_trunc('month', s.created_at at time zone 'America/Sao_Paulo')::date as month, s.id as sale_id, i.amount_cents, i.status,
      case when i.status = 'paid' then (i.paid_at at time zone 'America/Sao_Paulo')::date - i.due_on
           when i.status = 'cancelled' then 0 else v_today - i.due_on end as late_days
    from public.sales s join public.installments i on i.sale_id = s.id
    where s.status <> 'cancelled' and (p_store_id is null or s.store_id = p_store_id)
      and s.created_at > now() - interval '18 months'
  )
  select month, count(distinct sale_id), sum(amount_cents)::bigint,
    coalesce(sum(amount_cents) filter (where late_days >= 30), 0)::bigint,
    coalesce(sum(amount_cents) filter (where late_days >= 60), 0)::bigint,
    coalesce(sum(amount_cents) filter (where late_days >= 90), 0)::bigint,
    coalesce(sum(amount_cents) filter (where status = 'paid'), 0)::bigint
  from items group by month order by month desc;
end; $$;
revoke all on function public.vintage_report(uuid) from public, anon;
grant execute on function public.vintage_report(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 10. Announcements to stores.
create table public.store_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 120),
  body text not null check (length(trim(body)) between 3 and 4000),
  audience text not null check (audience in ('all', 'segment', 'store')),
  segment text,
  store_id uuid references public.stores(id),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint store_announcements_target check ((audience = 'segment') = (segment is not null) and (audience = 'store') = (store_id is not null))
);
create index store_announcements_created_idx on public.store_announcements (created_at desc);
create table public.store_announcement_reads (
  announcement_id uuid not null references public.store_announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  store_id uuid not null references public.stores(id),
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
create index store_announcement_reads_store_idx on public.store_announcement_reads (store_id);
alter table public.store_announcements enable row level security;
alter table public.store_announcement_reads enable row level security;
revoke all on public.store_announcements, public.store_announcement_reads from anon, authenticated;
grant select on public.store_announcements, public.store_announcement_reads to authenticated;

create or replace function private.announcement_targets_store(p_audience text, p_segment text, p_store_id uuid, p_target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_audience = 'all' or (p_audience = 'store' and p_store_id = p_target)
    or (p_audience = 'segment' and exists (select 1 from public.stores s where s.id = p_target and s.segment = p_segment))
$$;
create policy store_announcements_read on public.store_announcements for select to authenticated using (
  (select private.is_operator()) or private.announcement_targets_store(audience, segment, store_id, (select private.current_store_id()))
);
create policy store_announcement_reads_read on public.store_announcement_reads for select to authenticated using (
  (select private.is_operator()) or user_id = (select auth.uid())
);

create or replace function public.create_announcement(p_title text, p_body text, p_audience text, p_segment text, p_store_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_store record;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  insert into public.store_announcements (title, body, audience, segment, store_id, created_by)
  values (trim(p_title), trim(p_body), p_audience, case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end, (select auth.uid()))
  returning id into v_id;
  for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(p_audience, p_segment, p_store_id, s.id) loop
    perform private.notify_store(v_store.id, 'announcement.new', '/loja/comunicados', null, jsonb_build_object('title', left(trim(p_title), 120)));
  end loop;
  return v_id;
end; $$;
revoke all on function public.create_announcement(text, text, text, text, uuid) from public, anon;
grant execute on function public.create_announcement(text, text, text, text, uuid) to authenticated;

create or replace function public.mark_announcement_read(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.store_announcements a where a.id = p_id and private.announcement_targets_store(a.audience, a.segment, a.store_id, v_store)) then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  insert into public.store_announcement_reads (announcement_id, user_id, store_id) values (p_id, (select auth.uid()), v_store)
  on conflict (announcement_id, user_id) do nothing;
end; $$;
revoke all on function public.mark_announcement_read(uuid) from public, anon;
grant execute on function public.mark_announcement_read(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 11. Health of every store, current period vs previous.
create or replace function public.stores_health(p_days integer)
returns table (store_id uuid, name text, segment text, sales_now bigint, sales_cents_now bigint, sales_before bigint, sales_cents_before bigint,
  approved bigint, rejected bigint, open_cents bigint, overdue_cents bigint, overdue_before_ratio numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select s.id, s.name, s.segment,
    (select count(*) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => v_days)),
    (select coalesce(sum(x.sale_amount_cents), 0) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => v_days))::bigint,
    (select count(*) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => 2 * v_days) and x.created_at < now() - make_interval(days => v_days)),
    (select coalesce(sum(x.sale_amount_cents), 0) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => 2 * v_days) and x.created_at < now() - make_interval(days => v_days))::bigint,
    (select count(*) from public.applications a where a.store_id = s.id and a.status in ('approved', 'sale_completed') and a.submitted_at >= now() - make_interval(days => v_days)),
    (select count(*) from public.applications a where a.store_id = s.id and a.status = 'rejected' and a.submitted_at >= now() - make_interval(days => v_days)),
    (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales x on x.id = i.sale_id
      where x.store_id = s.id and x.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null)::bigint,
    (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales x on x.id = i.sale_id
      where x.store_id = s.id and x.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today)::bigint,
    -- Overdue ratio as it was v_days ago: open then = not paid yet at that time; overdue then = also due before that day.
    (select case when coalesce(sum(i.amount_cents), 0) = 0 then null
      else round(coalesce(sum(i.amount_cents) filter (where i.due_on < v_today - v_days), 0)::numeric / sum(i.amount_cents), 4) end
     from public.installments i join public.sales x on x.id = i.sale_id
     where x.store_id = s.id and x.status <> 'cancelled' and x.created_at < now() - make_interval(days => v_days) and i.agreement_id is null
       and i.status <> 'cancelled' and (i.status <> 'paid' or i.paid_at > now() - make_interval(days => v_days)))
  from public.stores s where s.active and s.slug not like 'loja-teste-qa-%'
  order by 11 desc, 5 desc;
end; $$;
revoke all on function public.stores_health(integer) from public, anon;
grant execute on function public.stores_health(integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 13. Saved replies.
create table public.reply_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 80),
  body text not null check (length(trim(body)) between 2 and 2000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.reply_templates enable row level security;
revoke all on public.reply_templates from anon, authenticated;
grant select, insert, update, delete on public.reply_templates to authenticated;
create policy reply_templates_read on public.reply_templates for select to authenticated using ((select private.is_operator()));
create policy reply_templates_insert on public.reply_templates for insert to authenticated with check ((select private.is_operator()) and created_by = (select auth.uid()));
create policy reply_templates_update on public.reply_templates for update to authenticated using ((select private.is_operator())) with check ((select private.is_operator()));
create policy reply_templates_delete on public.reply_templates for delete to authenticated using ((select private.is_operator()));

-- ---------------------------------------------------------------------------------------------
-- 14. Personal tasks and follow-ups.
create table public.operator_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 200),
  due_at timestamptz not null,
  application_id uuid references public.applications(id),
  sale_id uuid references public.sales(id),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  notified_at timestamptz
);
create index operator_tasks_owner_idx on public.operator_tasks (created_by, done_at, due_at);
create index operator_tasks_due_idx on public.operator_tasks (due_at) where done_at is null and notified_at is null;
alter table public.operator_tasks enable row level security;
revoke all on public.operator_tasks from anon, authenticated;
grant select, insert, update, delete on public.operator_tasks to authenticated;
create policy operator_tasks_read on public.operator_tasks for select to authenticated using ((select private.is_operator()) and created_by = (select auth.uid()));
create policy operator_tasks_insert on public.operator_tasks for insert to authenticated with check ((select private.is_operator()) and created_by = (select auth.uid()));
create policy operator_tasks_update on public.operator_tasks for update to authenticated using ((select private.is_operator()) and created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy operator_tasks_delete on public.operator_tasks for delete to authenticated using ((select private.is_operator()) and created_by = (select auth.uid()));

-- Called by the notifications cron (service role): one notification per task when it becomes due.
create or replace function public.notify_due_tasks()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.operator_tasks set notified_at = now()
    where done_at is null and notified_at is null and due_at <= now()
    returning created_by, title, application_id, sale_id
  ), inserted as (
    -- Notifications belong to a store: tasks linked to an application or sale notify; the others show in the inbox.
    insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
    select d.created_by, coalesce(a.store_id, s.store_id), d.application_id, 'task.due', '/operador/tarefas', jsonb_build_object('title', left(d.title, 120))
    from due d left join public.applications a on a.id = d.application_id left join public.sales s on s.id = d.sale_id
    where coalesce(a.store_id, s.store_id) is not null
    returning 1
  )
  select count(*) into v_count from inserted;
  return v_count;
end; $$;
revoke all on function public.notify_due_tasks() from public, anon, authenticated;
grant execute on function public.notify_due_tasks() to service_role;

-- ---------------------------------------------------------------------------------------------
-- 15. LGPD requests from data subjects and the export of a customer's data.
create table public.lgpd_requests (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  kind text not null check (kind in ('acesso', 'correcao', 'exclusao', 'portabilidade', 'revogacao', 'outro')),
  channel text check (channel is null or length(channel) <= 60),
  note text check (note is null or length(note) <= 2000),
  status text not null default 'open' check (status in ('open', 'done', 'denied')),
  resolution text check (resolution is null or length(resolution) <= 2000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index lgpd_requests_status_idx on public.lgpd_requests (status, created_at desc);
alter table public.lgpd_requests enable row level security;
revoke all on public.lgpd_requests from anon, authenticated;
grant select, insert, update on public.lgpd_requests to authenticated;
create policy lgpd_requests_read on public.lgpd_requests for select to authenticated using ((select private.is_operator()));
create policy lgpd_requests_insert on public.lgpd_requests for insert to authenticated with check ((select private.is_operator()) and created_by = (select auth.uid()));
create policy lgpd_requests_update on public.lgpd_requests for update to authenticated using ((select private.is_operator())) with check ((select private.is_operator()));

create or replace function public.customer_data_export(p_cpf text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cpf !~ '^[0-9]{11}$' then raise exception 'invalid cpf' using errcode = '22023'; end if;
  insert into public.audit_events (actor_id, event_type, details) values ((select auth.uid()), 'lgpd.export', jsonb_build_object('cpf_end', right(v_cpf, 4)));
  return jsonb_build_object(
    'generated_at', now(), 'cpf', v_cpf,
    'customers', coalesce((select jsonb_agg(to_jsonb(c) - 'created_by') from public.customers c where c.cpf = v_cpf), '[]'::jsonb),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'store', s.name, 'status', a.status, 'created_at', a.created_at, 'submitted_at', a.submitted_at,
        'proposed_sale_amount_cents', a.proposed_sale_amount_cents, 'sale_description', a.sale_description, 'consent_at', a.consent_at))
      from public.applications a join public.customers c on c.id = a.customer_id join public.stores s on s.id = a.store_id where c.cpf = v_cpf), '[]'::jsonb),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'action', d.action, 'reason', d.reason, 'created_at', d.created_at))
      from public.application_decisions d join public.applications a on a.id = d.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'type', doc.document_type, 'file_name', doc.file_name, 'created_at', doc.created_at, 'active', doc.active))
      from public.application_documents doc join public.applications a on a.id = doc.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'status', s.status, 'sale_amount_cents', s.sale_amount_cents, 'entry_cents', s.entry_cents,
        'installments', (select jsonb_agg(jsonb_build_object('number', i.installment_number, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'status', i.status, 'paid_at', i.paid_at) order by i.installment_number) from public.installments i where i.sale_id = s.id),
        'contract', (select jsonb_build_object('status', k.status, 'accepted_at', k.accepted_at, 'accepted_name', k.accepted_name, 'accepted_ip', k.accepted_ip, 'body', k.body) from public.sale_contracts k where k.sale_id = s.id)))
      from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'collection_contacts', coalesce((select jsonb_agg(jsonb_build_object('channel', cc.channel, 'outcome', cc.outcome, 'promised_on', cc.promised_on, 'note', cc.note, 'created_at', cc.created_at))
      from public.collection_contacts cc join public.sales s on s.id = cc.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'customer_requests', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'message', r.message, 'status', r.status, 'response', r.response, 'created_at', r.created_at)) from public.customer_requests r where r.cpf = v_cpf), '[]'::jsonb),
    'self_service_forms', coalesce((select jsonb_agg(to_jsonb(p) - 'handled_by' - 'upload_session_id') from public.pre_applications p where p.cpf = v_cpf), '[]'::jsonb),
    'restrictions', coalesce((select jsonb_agg(jsonb_build_object('reason', r.reason, 'created_at', r.created_at, 'removed_at', r.removed_at)) from public.cpf_restrictions r where r.cpf = v_cpf), '[]'::jsonb),
    'lgpd_requests', coalesce((select jsonb_agg(jsonb_build_object('kind', l.kind, 'status', l.status, 'created_at', l.created_at, 'resolved_at', l.resolved_at)) from public.lgpd_requests l where l.cpf = v_cpf), '[]'::jsonb)
  );
end; $$;
revoke all on function public.customer_data_export(text) from public, anon;
grant execute on function public.customer_data_export(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 12. Unified inbox: applications whose last message came from the store (waiting for the analyst).
create or replace function public.operator_inbox_messages()
returns table (application_id uuid, protocol text, store_name text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select m.application_id, a.protocol, s.name, m.body, m.created_at
  from (select distinct on (application_id) application_id, author_side, body, created_at from public.application_messages order by application_id, created_at desc) m
  join public.applications a on a.id = m.application_id join public.stores s on s.id = a.store_id
  where m.author_side = 'store'
  order by m.created_at;
end; $$;
revoke all on function public.operator_inbox_messages() from public, anon;
grant execute on function public.operator_inbox_messages() to authenticated;
