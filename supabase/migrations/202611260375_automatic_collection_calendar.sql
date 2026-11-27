-- D22 uses the collection calendar before claiming work from any automatic channel.
create or replace function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql stable strict set search_path = '' as $$
  select local_time.value::time >= time '08:00' and local_time.value::time < time '20:00'
    and extract(isodow from local_time.value) <> 7
    and not exists (select 1 from public.holidays h where h.day = local_time.value::date)
  from (select p_at at time zone 'America/Sao_Paulo' as value) local_time;
$$;

CREATE OR REPLACE FUNCTION public.claim_promise_deliveries(p_limit integer DEFAULT 50, p_pix boolean DEFAULT false)
 RETURNS TABLE(delivery_id uuid, delivery_token uuid, payload jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; r record; d public.operational_deliveries; v_cpf text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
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
      'protocol', a.protocol, 'open_cents', (select coalesce(sum(i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents,i.due_on,v_today) else 0 end),0)
        from public.installments i where i.sale_id = r.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= v_today),
      'pay_token', case when coalesce(p_pix,false) then private.issue_payment_link(r.sale_id,'promise') end)
    into payload from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = r.sale_id;
    return next;
  end loop;
end; $function$;

create or replace function public.claim_push_due_reminder_jobs(p_limit integer default 200)
returns table (installment_id uuid, cpf text, kind text, due_on date, amount_cents bigint, store_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  update public.push_due_reminders r set status = 'unknown', completed_at = now(), last_error = 'claim_timeout'
  where r.status = 'sending' and r.claimed_at < now() - interval '1 hour';
  return query
    with due as (
      select i.id as installment_id, c.cpf,
        case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end as kind,
        i.due_on, i.amount_cents, st.name as store_name
      from public.installments i
      join public.sales s on s.id = i.sale_id
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.stores st on st.id = i.store_id
      left join public.customer_push_preferences pref on pref.cpf = c.cpf
      left join public.push_due_reminders r on r.installment_id = i.id
        and r.kind = case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end
      where i.due_on in (v_today, v_today + 1, v_today + 3, v_today + 7)
        and i.due_on = v_today + case when i.due_on = v_today then 0 else coalesce(pref.days_before, 3) end
        and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and exists (select 1 from public.push_subscriptions p where p.area = 'customer' and p.customer_cpf = c.cpf)
        and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all')
        and (r.installment_id is null or (r.status = 'retry' and r.next_attempt_at <= now() and r.attempt_count < 3))
        and (i.due_on = v_today or not exists (select 1 from public.push_due_reminders old
          where old.installment_id = i.id and old.kind <> 'due_today' and old.kind <> ('due_' || coalesce(pref.days_before, 3)::text)))
      order by i.due_on, i.id
      limit greatest(1, least(coalesce(p_limit, 200), 1000))
    ), claimed as (
      insert into public.push_due_reminders (installment_id, kind, status, attempt_count, claimed_at)
      select due.installment_id, due.kind, 'sending', 1, now() from due
      on conflict (installment_id, kind) do update set status = 'sending',
        attempt_count = public.push_due_reminders.attempt_count + 1, claimed_at = now(), completed_at = null,
        next_attempt_at = null, last_error = null
      where public.push_due_reminders.status = 'retry' and public.push_due_reminders.next_attempt_at <= now()
        and public.push_due_reminders.attempt_count < 3
      returning installment_id, push_due_reminders.kind
    )
    select due.installment_id, due.cpf, due.kind, due.due_on, due.amount_cents, due.store_name
    from due join claimed using (installment_id, kind);
end; $$;

create or replace function public.claim_push_due_reminders(p_limit integer default 200)
returns table (cpf text, kind text, due_on date, amount_cents bigint, store_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  return query
    with due as (
      select i.id, c.cpf, case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end as kind,
        i.due_on, i.amount_cents, st.name
      from public.installments i
      join public.sales s on s.id = i.sale_id
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.stores st on st.id = i.store_id
      left join public.customer_push_preferences pref on pref.cpf = c.cpf
      where i.due_on in (v_today, v_today + 1, v_today + 3, v_today + 7)
        and i.due_on in (v_today, v_today + coalesce(pref.days_before, 3)) and s.status = 'active'
        and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and exists (select 1 from public.push_subscriptions p where p.customer_cpf = c.cpf and p.area = 'customer')
        and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all')
        and not exists (select 1 from public.push_due_reminders r where r.installment_id = i.id
          and ((i.due_on = v_today and r.kind = 'due_today') or (i.due_on <> v_today and r.kind <> 'due_today')))
      order by i.due_on, i.id
      limit greatest(1, least(coalesce(p_limit, 200), 1000))
    ), claimed as (
      insert into public.push_due_reminders (installment_id, kind)
      select due.id, due.kind from due on conflict do nothing
      returning installment_id, push_due_reminders.kind
    )
    select due.cpf, due.kind, due.due_on, due.amount_cents, due.name
    from due join claimed on claimed.installment_id = due.id and claimed.kind = due.kind;
end; $$;

notify pgrst, 'reload schema';
