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
      private.issue_payment_link(s.id,'reminder'),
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

create function public.issue_collection_payment_link(p_sale_id uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not exists (
    select 1 from public.collection_send_claims c
    where c.sale_id=p_sale_id and c.day=(now() at time zone 'America/Sao_Paulo')::date
  ) then return null; end if;
  return private.issue_payment_link(p_sale_id,'reminder');
end;
$$;
revoke all on function public.issue_collection_payment_link(uuid) from public,anon,authenticated,service_role;
grant execute on function public.issue_collection_payment_link(uuid) to authenticated;

-- A payment link can show the recorded payment for its own sale while the link is valid.
create or replace function public.pay_link_receipts(p_token text, p_item_id uuid default null, p_kind text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_sale uuid;
  v_receipts jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$'
    or (p_item_id is null) <> (p_kind is null)
    or (p_kind is not null and p_kind not in ('parcela', 'acordo','lote')) then return null; end if;

  v_sale := private.payment_link_sale(p_token);
  if v_sale is null then
    -- Settled sales retain read-only receipts for the original link lifetime.
    select s.id into v_sale
    from public.payment_links l join public.sales s on s.id=l.sale_id and s.store_id=l.store_id
    where l.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
      and l.expires_at>now() and s.status='paid' and private.sale_contract_payment_allowed(s.id);
  end if;
  if v_sale is null then
    if exists(select 1 from public.payment_links l
      where l.token_hash = encode(extensions.digest(p_token,'sha256'),'hex') and l.expires_at <= now()) then
      return '{"status":"expired"}'::jsonb;
    end if;
    return null;
  end if;

  with receipts as (
    select i.id as item_id, 'parcela'::text as kind, i.installment_number as number,
      false as is_entry, i.paid_amount_cents, i.paid_at, null::jsonb as items
    from public.sales s join public.installments i on i.sale_id = s.id and i.store_id = s.store_id
    where s.id = v_sale and i.status = 'paid' and i.paid_amount_cents > 0 and (i.paid_at <= now() or (i.paid_method='manual'
        and (i.paid_at at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date))
      and (p_item_id is null or (p_kind = 'parcela' and i.id = p_item_id))
    union all
    select i.id, 'acordo', i.number, i.is_entry, i.paid_amount_cents, i.paid_at,null::jsonb
    from public.sales s
    join public.agreements a on a.sale_id = s.id and a.store_id = s.store_id
    join public.agreement_installments i on i.agreement_id = a.id and i.store_id = a.store_id
    where s.id = v_sale and i.status = 'paid' and i.paid_amount_cents > 0 and (i.paid_at <= now() or (i.paid_method='manual'
        and (i.paid_at at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date))
      and (p_item_id is null or (p_kind = 'acordo' and i.id = p_item_id))
    union all
    select b.id,'lote',0,false,b.paid_amount_cents,b.paid_at,
      (select jsonb_agg(jsonb_build_object('number',(x->>'installment_number')::integer,
        'amount_cents',(x->>'pay_cents')::bigint) order by (x->>'installment_number')::integer)
        from jsonb_array_elements(b.items) x)
    from public.sales s join public.installment_bundles b on b.sale_id=s.id and b.store_id=s.store_id
    where s.id=v_sale and b.status='paid' and b.paid_amount_cents>0 and b.paid_at<=now()
      and (p_item_id is null or (p_kind='lote' and b.id=p_item_id))
  )
  select coalesce(jsonb_agg(case when r.items is null then to_jsonb(r)-'items' else to_jsonb(r) end order by r.paid_at desc,r.kind,r.number,r.item_id),'[]'::jsonb)
    into v_receipts from receipts r;
  return jsonb_build_object('status','ok','receipts',v_receipts);
end;
$$;

notify pgrst, 'reload schema';
