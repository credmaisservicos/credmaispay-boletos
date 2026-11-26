create function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql immutable strict set search_path='' as $$
  select (p_at at time zone 'America/Sao_Paulo')::time >= time '08:00'
     and (p_at at time zone 'America/Sao_Paulo')::time < time '20:00';
$$;
revoke all on function private.automatic_collection_open(timestamptz) from public,anon,authenticated,service_role;
grant execute on function private.automatic_collection_open(timestamptz) to postgres;

create or replace function public.claim_due_notification_jobs(p_channels text[],p_limit integer default 25,p_pix boolean default false)
returns table(job_id uuid,channel text,customer_email text,customer_phone text,customer_name text,
  due_on date,amount_cents bigint,boleto_url text,digitable_line text,protocol text,reminder_kind text,pay_token text,late_fee_bps integer,late_interest_monthly_bps integer)
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_pix boolean := coalesce(p_pix,false); v_ids uuid[]; v_cpf text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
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
      case when v_pix then private.issue_payment_link(s.id,'reminder') end,
      s.late_fee_bps,s.late_interest_monthly_bps
    from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids);
end; $$;

create or replace function public.claim_contract_deliveries(p_limit integer default 50)
returns table(delivery_id uuid, delivery_token uuid, payload jsonb)
language plpgsql security definer set search_path = '' as $$
declare r record; d public.operational_deliveries;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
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
