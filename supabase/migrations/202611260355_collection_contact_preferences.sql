create function private.contact_channel_blocked(p_cpf text, p_channel text)
returns boolean language sql stable set search_path = '' as $$
  select exists(select 1 from public.contact_optouts o
    where o.cpf = p_cpf and o.channel in (p_channel, 'all'));
$$;
revoke all on function private.contact_channel_blocked(text, text) from public, anon, authenticated, service_role;

create or replace function public.customer_set_contact_pref(p_token text, p_channel text, p_allowed boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_channel is null or p_channel not in ('whatsapp', 'email') or p_allowed is null then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if p_allowed then
    delete from public.contact_optouts where cpf = v_cpf and channel = p_channel;
  else
    insert into public.contact_optouts (cpf, channel, reason) values (v_cpf, p_channel, 'Pedido pelo cliente no app')
    on conflict (cpf, channel) do nothing;
  end if;
  return 'ok';
end;
$$;

create or replace function public.claim_collection_send(p_sale_id uuid, p_channels text[])
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_claimed text[] := '{}';
  v_channel text;
  v_cpf text;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select c.cpf into v_cpf from public.sales s
  join public.applications a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
  where s.id = p_sale_id and s.status = 'active';
  if v_cpf is null then return v_claimed; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  delete from public.collection_send_claims where day < v_today - 7;
  foreach v_channel in array coalesce(p_channels, '{}') loop
    if v_channel in ('whatsapp', 'email') and not private.contact_channel_blocked(v_cpf, v_channel) then
      insert into public.collection_send_claims (sale_id, day, channel) values (p_sale_id, v_today, v_channel) on conflict do nothing;
      if found then v_claimed := v_claimed || v_channel; end if;
    end if;
  end loop;
  return v_claimed;
end;
$$;

create or replace function public.claim_due_notification_jobs(p_channels text[],p_limit integer default 25,p_pix boolean default false)
returns table(job_id uuid,channel text,customer_email text,customer_phone text,customer_name text,
  due_on date,amount_cents bigint,boleto_url text,digitable_line text,protocol text,reminder_kind text,pay_token text,late_fee_bps integer,late_interest_monthly_bps integer,reminder_stage smallint)
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_pix boolean := coalesce(p_pix,false); v_ids uuid[]; v_cpf text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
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
    join public.sales sx on sx.id = coalesce(i.sale_id,ag.sale_id) and sx.store_id = j.store_id
    join public.applications ax on ax.id = sx.application_id and ax.store_id = sx.store_id
    join public.customers cx on cx.id = ax.customer_id and cx.store_id = ax.store_id
    where not private.contact_channel_blocked(cx.cpf, j.channel)
      and j.status = 'scheduled' and j.scheduled_on <= v_today and j.channel = any(p_channels) and (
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
  -- A preference may have changed between nomination and the CPF lock.
  with blocked as (
    select j.id from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) and private.contact_channel_blocked(cu.cpf, j.channel)
  )
  update public.notification_jobs j set status = 'cancelled', last_error_code = 'contact_opted_out', updated_at = now()
  from blocked b where j.id = b.id;
  return query
    select j.id,j.channel,cu.email,cu.phone,cu.full_name,coalesce(i.due_on,ai.due_on),coalesce(i.amount_cents,ai.amount_cents),
      coalesce(i.boleto_url,ai.boleto_url),coalesce(i.digitable_line,ai.digitable_line),a.protocol,j.reminder_kind,
      case when v_pix then private.issue_payment_link(s.id,'reminder') end,
      s.late_fee_bps,s.late_interest_monthly_bps,j.reminder_stage
    from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) and j.status = 'sending';
end; $$;

notify pgrst, 'reload schema';
