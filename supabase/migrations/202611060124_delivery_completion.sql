-- Reservations are separate from provider acceptance. No message body, token, CPF or recipient is persisted here.
create table public.operational_deliveries (
  id uuid primary key default gen_random_uuid(),
  delivery_key text not null unique check (length(delivery_key) between 1 and 180),
  kind text not null check (kind in ('promise', 'contract', 'monthly')),
  reference_id uuid,
  store_id uuid references public.stores(id),
  scope text,
  report_month date,
  cycle integer not null default 1 check (cycle between 1 and 3),
  status text not null default 'reserved' check (status in ('pending', 'reserved', 'sending', 'sent', 'failed', 'unknown', 'cancelled')),
  claim_token uuid not null default gen_random_uuid(),
  attempts integer not null default 1 check (attempts >= 0),
  channel_outcomes jsonb not null default '{}'::jsonb,
  error_code text check (error_code in ('provider_rejected', 'provider_unknown', 'no_recipient', 'interrupted', 'not_applicable')),
  retry_after timestamptz not null default now(),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind in ('promise', 'contract') and reference_id is not null and scope is null and report_month is null)
    or (kind = 'monthly' and reference_id is null and scope is not null and scope ~ '^(store:[0-9a-f-]{36}|operator)$' and report_month is not null))
);
create index operational_deliveries_queue_idx on public.operational_deliveries(status, retry_after, created_at);
create index operational_deliveries_store_idx on public.operational_deliveries(store_id, created_at desc);
alter table public.operational_deliveries enable row level security;
revoke all on public.operational_deliveries from public, anon, authenticated;
grant all on public.operational_deliveries to service_role;
grant select (id, kind, reference_id, store_id, scope, report_month, cycle, status, attempts, channel_outcomes,
  error_code, retry_after, accepted_at, created_at, updated_at) on public.operational_deliveries to authenticated;
create policy operational_deliveries_operator_read on public.operational_deliveries
  for select to authenticated using ((select private.is_operator()));

create function private.operational_delivery_due(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.operational_deliveries d where d.delivery_key = p_key
    and not (d.status = 'pending' or (d.status = 'failed' and d.attempts < 5 and d.retry_after <= now())));
$$;
revoke all on function private.operational_delivery_due(text) from public, anon, authenticated;

create function private.reserve_operational_delivery(p_kind text, p_key text, p_reference uuid,
  p_store uuid, p_scope text default null, p_month date default null, p_cycle integer default 1)
returns public.operational_deliveries language plpgsql security definer set search_path = '' as $$
declare v public.operational_deliveries;
begin
  insert into public.operational_deliveries(kind, delivery_key, reference_id, store_id, scope, report_month, cycle)
    values(p_kind, p_key, p_reference, p_store, p_scope, p_month, p_cycle)
    on conflict (delivery_key) do nothing returning * into v;
  if found then return v; end if;
  select * into v from public.operational_deliveries where delivery_key = p_key for update;
  if v.status = 'pending' or (v.status = 'failed' and v.attempts < 5 and v.retry_after <= now()) then
    update public.operational_deliveries set status = 'reserved', claim_token = gen_random_uuid(),
      attempts = attempts + 1, error_code = null, channel_outcomes = '{}'::jsonb, updated_at = now()
      where id = v.id returning * into v;
    return v;
  end if;
  return null;
end; $$;
revoke all on function private.reserve_operational_delivery(text, text, uuid, uuid, text, date, integer) from public, anon, authenticated;

create function public.expire_operational_deliveries()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  -- A crashed worker may have sent the request. Never reclaim these automatically.
  update public.operational_deliveries set status = 'unknown', error_code = 'interrupted', updated_at = now()
    where status = 'sending' and updated_at < now() - interval '10 minutes';
  get diagnostics v_count = row_count;
  update public.operational_deliveries set status = 'failed', error_code = 'interrupted', claim_token = gen_random_uuid(),
    retry_after = now() + interval '1 hour', updated_at = now()
    where status = 'reserved' and updated_at < now() - interval '10 minutes';
  update public.operational_deliveries d set status = 'cancelled', error_code = 'not_applicable', updated_at = now()
    where d.status in ('pending','failed') and (
      (d.kind = 'promise' and not exists(select 1 from public.collection_contacts cc join public.sales s on s.id = cc.sale_id
        where cc.id = d.reference_id and cc.promise_status = 'open' and cc.promised_on = (now() at time zone 'America/Sao_Paulo')::date and s.status = 'active'
          and not exists(select 1 from public.collection_contacts n where n.sale_id = cc.sale_id and n.created_at > cc.created_at)
          and exists(select 1 from public.installments i where i.sale_id = cc.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= cc.promised_on)))
      or (d.kind = 'contract' and not exists(select 1 from public.sale_contracts k join public.sales s on s.id = k.sale_id
        where k.sale_id = d.reference_id and k.status = 'pending' and s.status = 'active'))
      or (d.kind = 'monthly' and d.store_id is not null and not exists(select 1 from public.stores s where s.id = d.store_id and s.active)));
  return v_count;
end; $$;

create function public.begin_operational_delivery(p_id uuid, p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.operational_deliveries set status = 'sending', updated_at = now()
    where id = p_id and claim_token = p_token and status = 'reserved' and updated_at >= now() - interval '10 minutes';
  return found;
end; $$;

create function public.claim_promise_deliveries(p_limit integer default 50, p_pix boolean default false)
returns table(delivery_id uuid, delivery_token uuid, payload jsonb)
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; r record; d public.operational_deliveries; v_cpf text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for r in
    select cc.id, cc.sale_id, s.store_id from public.collection_contacts cc join public.sales s on s.id = cc.sale_id
    where cc.outcome = 'promised' and cc.promise_status = 'open' and cc.promised_on = v_today
      and cc.promise_reminded_at is null and s.status = 'active'
      and not exists (select 1 from public.collection_contacts n where n.sale_id = cc.sale_id and n.created_at > cc.created_at)
      and exists (select 1 from public.installments i where i.sale_id = cc.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= v_today)
      and private.operational_delivery_due('promise:' || cc.id)
    order by cc.created_at, cc.id limit least(greatest(coalesce(p_limit,50),1),200) for update of cc skip locked
  loop
    d := private.reserve_operational_delivery('promise', 'promise:' || r.id, r.id, r.store_id);
    if d.id is null then continue; end if;
    select c.cpf into v_cpf from public.sales s join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id where s.id = r.sale_id;
    -- Contact recovery takes the same lock before invalidating links and replacing contacts.
    perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
    delivery_id := d.id; delivery_token := d.claim_token;
    select jsonb_build_object('contact_id', r.id, 'sale_id', r.sale_id, 'customer_name', c.full_name,
      'phone', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp','all')) then null else c.phone end,
      'email', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('email','all')) then null else c.email end,
      'protocol', a.protocol, 'open_cents', (select coalesce(sum(i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.amount_cents,i.due_on,v_today) else 0 end),0)
        from public.installments i where i.sale_id = r.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= v_today),
      'pay_token', case when coalesce(p_pix,false) then private.issue_payment_link(r.sale_id,'promise') end)
    into payload from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = r.sale_id;
    return next;
  end loop;
end; $$;

create function public.claim_contract_deliveries(p_limit integer default 50)
returns table(delivery_id uuid, delivery_token uuid, payload jsonb)
language plpgsql security definer set search_path = '' as $$
declare r record; d public.operational_deliveries;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for r in
    select k.sale_id, s.store_id, (select count(*)::integer + 1 from public.contract_reminders cr where cr.sale_id = k.sale_id) as cycle
    from public.sale_contracts k join public.sales s on s.id = k.sale_id
    where k.status = 'pending' and s.status = 'active' and k.created_at < now() - interval '1 day'
      and (select count(*) from public.contract_reminders cr where cr.sale_id = k.sale_id) < 3
      and not exists(select 1 from public.contract_reminders cr where cr.sale_id = k.sale_id and cr.sent_at > now() - interval '2 days')
      and private.operational_delivery_due('contract:' || k.sale_id || ':' || (select count(*) + 1 from public.contract_reminders cr where cr.sale_id = k.sale_id))
    order by k.created_at, k.sale_id limit least(greatest(coalesce(p_limit,50),1),200) for update of k skip locked
  loop
    d := private.reserve_operational_delivery('contract', 'contract:' || r.sale_id || ':' || r.cycle, r.sale_id, r.store_id, null, null, r.cycle);
    if d.id is null then continue; end if;
    delivery_id := d.id; delivery_token := d.claim_token;
    select jsonb_build_object('sale_id', s.id, 'name', c.full_name,
      'phone', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp','all')) then null else c.phone end,
      'email', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('email','all')) then null else c.email end,
      'store_name', st.name, 'protocol', a.protocol)
    into payload from public.sales s join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id where s.id = r.sale_id;
    return next;
  end loop;
end; $$;

create function public.claim_monthly_delivery(p_scope text, p_month date)
returns table(delivery_id uuid, delivery_token uuid, payload jsonb)
language plpgsql security definer set search_path = '' as $$
declare d public.operational_deliveries; v_store uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_scope is null or p_scope !~ '^(store:[0-9a-f-]{36}|operator)$' or p_month is null or extract(day from p_month) <> 1 then raise exception 'invalid report'; end if;
  if exists(select 1 from public.monthly_reports_sent where scope = p_scope and month = p_month) then return; end if;
  if p_scope <> 'operator' then
    v_store := substring(p_scope from 7)::uuid;
    if not exists(select 1 from public.stores where id = v_store and active) then return; end if;
  end if;
  d := private.reserve_operational_delivery('monthly', 'monthly:' || p_scope || ':' || p_month, null, v_store, p_scope, p_month);
  if d.id is null then return; end if;
  delivery_id := d.id; delivery_token := d.claim_token; payload := '{}'::jsonb; return next;
end; $$;

-- Materialize intent before provider configuration or report data are consulted. A failure during
-- days 1-3 must remain recoverable after that window, even if no request reached the provider.
create function public.ensure_monthly_deliveries(p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'invalid report month'; end if;
  insert into public.operational_deliveries(kind,delivery_key,store_id,scope,report_month,status,attempts)
  select 'monthly','monthly:' || targets.scope || ':' || p_month,targets.store_id,targets.scope,p_month,'pending',0
  from (select s.id as store_id,'store:' || s.id as scope from public.stores s where s.active and s.slug not like 'loja-teste-qa-%'
    union all select null::uuid,'operator') targets
  where not exists(select 1 from public.monthly_reports_sent m where m.scope = targets.scope and m.month = p_month)
  on conflict(delivery_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end; $$;

create function public.claim_manual_contract_delivery(p_sale_id uuid)
returns table(delivery_id uuid, delivery_token uuid, payload jsonb)
language plpgsql security definer set search_path = '' as $$
declare r record; d public.operational_deliveries; v_cycle integer;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select k.sale_id, s.store_id into r from public.sale_contracts k join public.sales s on s.id = k.sale_id
    where k.sale_id = p_sale_id and k.status = 'pending' and s.status = 'active' for update of k;
  if not found then return; end if;
  select count(*)::integer + 1 into v_cycle from public.contract_reminders where sale_id = p_sale_id;
  if v_cycle > 3 or exists(select 1 from public.contract_reminders where sale_id = p_sale_id and sent_at > now() - interval '1 hour')
    or exists(select 1 from public.operational_deliveries where kind = 'contract' and reference_id = p_sale_id and status in ('reserved','sending','unknown')) then return; end if;
  d := private.reserve_operational_delivery('contract', 'contract:' || p_sale_id || ':' || v_cycle, p_sale_id, r.store_id, null, null, v_cycle);
  if d.id is null then return; end if;
  delivery_id := d.id; delivery_token := d.claim_token;
  select jsonb_build_object('sale_id', s.id, 'name', c.full_name,
    'phone', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp','all')) then null else c.phone end,
    'email', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('email','all')) then null else c.email end,
    'store_name', st.name, 'protocol', a.protocol)
  into payload from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id where s.id = p_sale_id;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'delivery.contract_requested',
    jsonb_build_object('delivery_id',d.id,'sale_id',p_sale_id));
  return next;
end; $$;

create function private.accept_operational_delivery(p_delivery public.operational_deliveries)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_delivery.kind = 'promise' then
    update public.collection_contacts set promise_reminded_at = now() where id = p_delivery.reference_id and promise_reminded_at is null;
  elsif p_delivery.kind = 'contract' then
    insert into public.contract_reminders(id,sale_id) values(p_delivery.id,p_delivery.reference_id) on conflict(id) do nothing;
  else
    insert into public.monthly_reports_sent(scope,month) values(p_delivery.scope,p_delivery.report_month) on conflict do nothing;
  end if;
end; $$;
revoke all on function private.accept_operational_delivery(public.operational_deliveries) from public, anon, authenticated;

create function public.finish_operational_delivery(p_id uuid, p_token uuid, p_outcome text, p_channels jsonb, p_error text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare d public.operational_deliveries;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_outcome is null or p_outcome not in ('sent','failed','unknown') or p_channels is null or jsonb_typeof(p_channels) <> 'object'
    or exists(select 1 from jsonb_each_text(p_channels) j where j.key not in ('email','whatsapp') or j.value is null or j.value not in ('accepted','failed','unknown','skipped')) then raise exception 'invalid delivery outcome'; end if;
  select * into d from public.operational_deliveries where id = p_id and claim_token = p_token for update;
  if not found or d.status not in ('reserved','sending','unknown') or (d.status = 'reserved' and p_outcome <> 'failed') then return false; end if;
  if (p_outcome = 'sent') <> exists(select 1 from jsonb_each_text(p_channels) j where j.value = 'accepted')
    or (p_outcome = 'failed' and exists(select 1 from jsonb_each_text(p_channels) j where j.value = 'unknown')) then raise exception 'inconsistent delivery outcome'; end if;
  if p_outcome = 'sent' then perform private.accept_operational_delivery(d); end if;
  update public.operational_deliveries set status = p_outcome, channel_outcomes = p_channels, error_code = p_error,
    accepted_at = case when p_outcome = 'sent' then now() end,
    retry_after = now() + interval '1 hour', updated_at = now() where id = d.id;
  return true;
end; $$;

-- Recovery is administrative, audited and fenced against a concurrent worker or stale browser form.
create function public.resolve_operational_delivery(p_id uuid, p_updated_at timestamptz, p_outcome text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.operational_deliveries; v_status text;
begin
  if not (select private.operator_can('admin')) then raise exception 'administrator required' using errcode = '42501'; end if;
  if p_note is null or length(trim(p_note)) not between 10 and 1000 or p_outcome is null or p_outcome not in ('retry','sent','not_sent','cancel') then raise exception 'invalid recovery'; end if;
  select * into d from public.operational_deliveries where id = p_id for update;
  if not found or d.updated_at is distinct from p_updated_at or d.status not in ('failed','unknown') then raise exception 'delivery changed' using errcode = '40001'; end if;
  if p_outcome = 'retry' and d.status <> 'failed' then raise exception 'unknown delivery requires evidence'; end if;
  if p_outcome in ('sent','not_sent') and d.status <> 'unknown' then raise exception 'only unknown deliveries require reconciliation'; end if;
  v_status := case p_outcome when 'sent' then 'sent' when 'cancel' then 'cancelled' else 'pending' end;
  if p_outcome = 'sent' then perform private.accept_operational_delivery(d); end if;
  update public.operational_deliveries set status = v_status, claim_token = gen_random_uuid(), retry_after = now(), updated_at = now(),
    accepted_at = case when p_outcome = 'sent' then now() else accepted_at end where id = d.id;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'delivery.resolved',
    jsonb_build_object('delivery_id',d.id,'kind',d.kind,'previous_status',d.status,'outcome',p_outcome,'note',trim(p_note)));
end; $$;

-- Keep old RPC signatures for application rollback. Old workers reserve once; lacking a finish call,
-- their result becomes unknown for explicit review instead of allowing a duplicate delivery.
create or replace function public.claim_promise_reminders(p_limit integer default 50, p_pix boolean default false)
returns table(contact_id uuid,sale_id uuid,customer_name text,phone text,email text,protocol text,open_cents bigint,pay_token text)
language sql security definer set search_path = '' as $$
  select (r.payload->>'contact_id')::uuid,(r.payload->>'sale_id')::uuid,r.payload->>'customer_name',r.payload->>'phone',r.payload->>'email',r.payload->>'protocol',(r.payload->>'open_cents')::bigint,r.payload->>'pay_token'
  from public.claim_promise_deliveries(p_limit,p_pix) r where public.begin_operational_delivery(r.delivery_id,r.delivery_token);
$$;
create or replace function public.claim_contract_reminders(p_limit integer)
returns table(sale_id uuid,name text,phone text,email text,store_name text,protocol text,cpf text)
language sql security definer set search_path = '' as $$
  select (r.payload->>'sale_id')::uuid,r.payload->>'name',r.payload->>'phone',r.payload->>'email',r.payload->>'store_name',r.payload->>'protocol',c.cpf
  from public.claim_contract_deliveries(p_limit) r join public.sales s on s.id = (r.payload->>'sale_id')::uuid
    join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where public.begin_operational_delivery(r.delivery_id,r.delivery_token);
$$;
create or replace function public.claim_monthly_report(p_scope text,p_month date)
returns boolean language sql security definer set search_path = '' as $$
  select coalesce(bool_or(public.begin_operational_delivery(r.delivery_id,r.delivery_token)),false) from public.claim_monthly_delivery(p_scope,p_month) r;
$$;

revoke all on function public.expire_operational_deliveries(),public.begin_operational_delivery(uuid,uuid),public.claim_promise_deliveries(integer,boolean),public.claim_contract_deliveries(integer),public.claim_monthly_delivery(text,date),public.ensure_monthly_deliveries(date),public.claim_manual_contract_delivery(uuid),public.finish_operational_delivery(uuid,uuid,text,jsonb,text),public.resolve_operational_delivery(uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.expire_operational_deliveries(),public.begin_operational_delivery(uuid,uuid),public.claim_promise_deliveries(integer,boolean),public.claim_contract_deliveries(integer),public.claim_monthly_delivery(text,date),public.ensure_monthly_deliveries(date),public.finish_operational_delivery(uuid,uuid,text,jsonb,text) to service_role;
grant execute on function public.resolve_operational_delivery(uuid,timestamptz,text,text) to authenticated;
grant execute on function public.claim_manual_contract_delivery(uuid) to authenticated;

-- Preserve legacy notification scheduling/claim rules, but acquire customer locks before reading
-- recipients and issuing payment links. Locking only inside the link INSERT leaves an old-contact race.
create or replace function public.claim_due_notification_jobs(p_channels text[],p_limit integer default 25,p_pix boolean default false)
returns table(job_id uuid,channel text,customer_email text,customer_phone text,customer_name text,
  due_on date,amount_cents bigint,boleto_url text,digitable_line text,protocol text,reminder_kind text,pay_token text)
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_pix boolean := coalesce(p_pix,false); v_ids uuid[]; v_cpf text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channels is null or cardinality(p_channels) = 0
    or exists(select 1 from unnest(p_channels) channels(value) where value not in ('email','whatsapp')) then
    raise exception 'invalid notification channels' using errcode = '22023'; end if;
  update public.notification_jobs set status = 'failed',last_error_code = 'delivery_result_unknown',updated_at = now()
    where status = 'sending' and updated_at < now() - interval '15 minutes';
  with candidates as (
    select j.id from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements ag on ag.id = ai.agreement_id
    left join public.sales sx on sx.id = coalesce(i.sale_id,ag.sale_id)
    where j.status = 'scheduled' and j.scheduled_on <= v_today and j.channel = any(p_channels) and (
      (i.id is not null and i.status in ('issued','sent','overdue') and i.boleto_url is not null)
      or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is not null)
      or (v_pix and j.scheduled_on >= v_today - 2 and sx.status = 'active' and (
        (i.id is not null and i.status in ('scheduled','issued','sent','overdue') and i.boleto_url is null)
        or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is null))))
    order by j.scheduled_on,j.created_at limit least(greatest(coalesce(p_limit,25),1),100) for update of j skip locked
  ), claimed as (
    update public.notification_jobs j set status = 'sending',attempts = j.attempts + 1,updated_at = now()
      from candidates c where j.id = c.id returning j.id
  ) select array_agg(c.id) into v_ids from claimed c;
  for v_cpf in
    select distinct cu.cpf from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) order by cu.cpf
  loop perform pg_advisory_xact_lock(hashtextextended(v_cpf,0)); end loop;
  return query
    select j.id,j.channel,cu.email,cu.phone,cu.full_name,coalesce(i.due_on,ai.due_on),coalesce(i.amount_cents,ai.amount_cents),
      coalesce(i.boleto_url,ai.boleto_url),coalesce(i.digitable_line,ai.digitable_line),a.protocol,j.reminder_kind,
      case when v_pix then private.issue_payment_link(s.id,'reminder') end
    from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids);
end; $$;
revoke all on function public.claim_due_notification_jobs(text[],integer,boolean) from public,anon,authenticated;
grant execute on function public.claim_due_notification_jobs(text[],integer,boolean) to service_role;
