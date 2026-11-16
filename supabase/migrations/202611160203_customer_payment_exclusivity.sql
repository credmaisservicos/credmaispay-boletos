-- Do not expose a Pix or payoff while another live payment method for the same debt can still settle it.
create index customer_requests_open_proof_sale_idx on public.customer_requests(sale_id)
  where kind='comprovante' and status='open' and sale_id is not null;

create or replace function public.customer_installment_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (
  installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  return query
    select i.id,
      (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
      a.protocol, c.full_name, c.cpf, c.email, i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
      (i.boleto_url is not null or i.digitable_line is not null or (i.provider_charge_id is not null and i.pix_copy_paste is null))
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and i.installment_number = p_number and c.cpf = v_cpf
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null
      and not exists (select 1 from public.sale_payoffs p where p.sale_id = s.id and p.status = 'open' and p.charge_expires_at > now())
      and not exists (select 1 from public.installment_bundles b where b.sale_id=s.id and b.status='open' and b.charge_expires_at>now() and i.id=any(b.installment_ids))
      and not exists (select 1 from public.customer_requests r where r.sale_id=s.id and r.kind='comprovante' and r.status='open');
end;
$$;

create or replace function public.attach_installment_charge(p_installment_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz, p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_item public.installments; v_application_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_item from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_item.status in ('paid', 'cancelled') or v_item.agreement_id is not null then raise exception 'installment is not payable' using errcode = '22023'; end if;
  if v_item.boleto_url is not null or v_item.digitable_line is not null or (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null) then
    raise exception 'installment has a boleto charge' using errcode = '22023';
  end if;
  if exists (select 1 from public.sale_payoffs p where p.sale_id = v_item.sale_id and p.status = 'open' and p.charge_expires_at > now()) then
    raise exception 'sale payoff is active' using errcode = '22023';
  end if;
  if exists(select 1 from public.installment_bundles b where b.sale_id=v_item.sale_id and b.status='open'
    and b.charge_expires_at>now() and v_item.id=any(b.installment_ids)) then
    raise exception 'installment bundle is active' using errcode='22023';
  end if;
  if v_item.pix_copy_paste is not null and v_item.pix_expires_at > now() then raise exception 'a pix charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents < v_item.amount_cents then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.installments set provider_charge_id = p_charge_id, pix_copy_paste = p_copy_paste, pix_expires_at = p_expires_at where id = v_item.id;
  select application_id into v_application_id from public.sales where id = v_item.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_item.store_id, v_application_id, null, 'installment.pix_created',
    jsonb_build_object('installment_id', v_item.id, 'installment_number', v_item.installment_number, 'amount_cents', p_amount_cents, 'expires_at', p_expires_at));
end;
$$;

create or replace function public.complete_installment_pix(p_kind text, p_id uuid, p_charge_id text default null,
  p_copy_paste text default null, p_expires_at timestamptz default null, p_amount_cents bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_item public.installments; v_agreement_item public.agreement_installments; v_sale public.sales; v_sale_id uuid;
  v_store uuid; v_charge text; v_copy text; v_expiry timestamptz; v_amount bigint; v_payable boolean;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_kind = 'installment' then
    select sale_id into v_sale_id from public.installments where id = p_id;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    select * into v_sale from public.sales where id = v_sale_id for update;
    if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
    select * into v_item from public.installments where id = p_id for update;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    v_payable := v_item.sale_id = v_sale.id and v_sale.status = 'active'
      and v_item.status not in ('paid','cancelled') and v_item.agreement_id is null
      and v_item.boleto_url is null and v_item.digitable_line is null
      and not (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null)
      and not exists (select 1 from public.sale_payoffs p where p.sale_id = v_sale.id and p.status = 'open' and p.charge_expires_at > now())
      and not exists (select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open'
        and b.charge_expires_at>now() and v_item.id=any(b.installment_ids))
      and not exists (select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open');
    v_store := v_item.store_id; v_charge := v_item.provider_charge_id; v_copy := v_item.pix_copy_paste;
    v_expiry := v_item.pix_expires_at; v_amount := v_item.amount_cents;
  elsif p_kind = 'agreement_installment' then
    select * into v_agreement_item from public.agreement_installments where id = p_id for update;
    if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
    v_payable := v_agreement_item.status = 'open' and v_agreement_item.boleto_url is null
      and v_agreement_item.digitable_line is null and exists (select 1 from public.agreements a
      join public.sales s on s.id = a.sale_id where a.id = v_agreement_item.agreement_id and a.status = 'active' and s.status = 'active');
    select sale_id into v_sale_id from public.agreements where id=v_agreement_item.agreement_id;
    v_payable := v_payable and not exists(select 1 from public.customer_requests r
      where r.sale_id=v_sale_id and r.kind='comprovante' and r.status='open');
    v_store := v_agreement_item.store_id; v_charge := v_agreement_item.pix_charge_id; v_copy := v_agreement_item.pix_copy_paste;
    v_expiry := v_agreement_item.pix_expires_at; v_amount := v_agreement_item.amount_cents;
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  if p_charge_id is not null and (length(p_charge_id) not between 1 and 120 or length(coalesce(p_copy_paste,'')) not between 1 and 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents is null or p_amount_cents < v_amount) then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  if not v_payable then return jsonb_build_object('unavailable',true); end if;
  if v_copy is not null and v_expiry > now() then
    if p_charge_id is not null and p_charge_id is distinct from v_charge then return jsonb_build_object('unavailable',true); end if;
    select h.amount_cents into v_amount from public.bank_charge_history h where h.charge_id = v_charge;
    return jsonb_build_object('copyPaste',v_copy,'expiresAt',v_expiry,'amountCents',v_amount);
  end if;
  if p_charge_id is null then return null; end if;
  if p_expires_at <= now() then return jsonb_build_object('unavailable',true); end if;
  perform private.remember_bank_charge(p_charge_id,p_kind,p_id,v_store,p_amount_cents,p_expires_at);
  if p_kind = 'installment' then
    perform public.attach_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  else
    perform public.attach_agreement_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  end if;
  return jsonb_build_object('copyPaste',p_copy_paste,'expiresAt',p_expires_at,'amountCents',p_amount_cents);
end $$;

create or replace function public.customer_sale_payoff(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_sale record; v_items jsonb; v_original bigint; v_discount bigint; v_charge public.sale_payoffs; v_last_charge text;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  select s.id, a.protocol, c.full_name, c.cpf, c.email into v_sale
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where s.id = p_sale_id and c.cpf = v_cpf and s.status = 'active'
    and not exists (select 1 from public.agreements g where g.sale_id = s.id and g.status = 'active')
    and not exists (
      select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid','cancelled') and i.agreement_id is null
        and (i.boleto_url is not null or i.digitable_line is not null
          or (i.provider_charge_id is not null and i.pix_copy_paste is null)
          or (i.pix_copy_paste is not null and i.pix_expires_at > now()))
    )
    and not exists(select 1 from public.installment_bundles b where b.sale_id=s.id and b.status='open' and b.charge_expires_at>now())
    and not exists(select 1 from public.customer_requests r where r.sale_id=s.id and r.kind='comprovante' and r.status='open');
  if not found then return null; end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number),sum(p.amount_cents+p.late_charges_cents),sum(p.discount_cents)
  into v_items,v_original,v_discount from private.sale_payoff_items(v_sale.id,v_today) p;
  if v_items is null then return null; end if;
  select * into v_charge from public.sale_payoffs where sale_id=v_sale.id and status='open'
    and amount_cents=v_original-v_discount and charge_expires_at>now();
  select charge_id into v_last_charge from public.sale_payoffs where sale_id=v_sale.id order by created_at desc limit 1;
  return jsonb_build_object('sale_id',v_sale.id,'protocol',v_sale.protocol,'payer_name',v_sale.full_name,'payer_cpf',v_sale.cpf,'payer_email',v_sale.email,
    'original_cents',v_original,'discount_cents',v_discount,'amount_cents',v_original-v_discount,'items',v_items,
    'last_charge_id',v_last_charge,'pix_copy_paste',v_charge.pix_copy_paste,'pix_expires_at',v_charge.charge_expires_at);
end;
$$;

create or replace function public.attach_sale_payoff_charge(p_sale_id uuid,p_charge_id text,p_copy_paste text,p_expires_at timestamptz,p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_items jsonb; v_ids uuid[]; v_original bigint; v_discount bigint;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status <> 'active' or exists(select 1 from public.agreements g where g.sale_id=v_sale.id and g.status='active') then
    raise exception 'sale is not payable' using errcode = '22023';
  end if;
  if exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open') then
    raise exception 'payment proof is under review' using errcode='22023';
  end if;
  if exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open' and b.charge_expires_at>now()) then
    raise exception 'installment bundle is active' using errcode='22023';
  end if;
  if exists(select 1 from public.sale_payoffs where charge_id=p_charge_id and sale_id=v_sale.id and status='open') then return; end if;
  if p_charge_id is null or length(p_charge_id)>120 or p_copy_paste is null or length(p_copy_paste)>1000
    or p_expires_at is null or p_expires_at>now()+interval '4 days' then raise exception 'invalid charge details' using errcode='22023'; end if;
  perform 1 from public.installments where sale_id=v_sale.id order by installment_number for update;
  if exists(
    select 1 from public.installments i where i.sale_id=v_sale.id and i.status not in ('paid','cancelled') and i.agreement_id is null
      and (i.boleto_url is not null or i.digitable_line is not null
        or (i.provider_charge_id is not null and i.pix_copy_paste is null)
        or (i.pix_copy_paste is not null and i.pix_expires_at>now()))
  ) then raise exception 'installment payment is active' using errcode='22023'; end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number),array_agg(p.installment_id order by p.installment_number),
    sum(p.amount_cents+p.late_charges_cents),sum(p.discount_cents)
  into v_items,v_ids,v_original,v_discount from private.sale_payoff_items(v_sale.id,v_today) p;
  if v_items is null then raise exception 'nothing to pay' using errcode='22023'; end if;
  if p_amount_cents is distinct from v_original-v_discount then raise exception 'payoff amount changed' using errcode='22023'; end if;
  update public.sale_payoffs set status='replaced' where sale_id=v_sale.id and status='open';
  insert into public.sale_payoffs(store_id,sale_id,original_cents,discount_cents,amount_cents,installment_ids,items,charge_id,pix_copy_paste,charge_expires_at)
  values(v_sale.store_id,v_sale.id,v_original,v_discount,p_amount_cents,v_ids,v_items,p_charge_id,p_copy_paste,p_expires_at);
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,null,'payoff.pix_created',
    jsonb_build_object('sale_id',v_sale.id,'amount_cents',p_amount_cents,'discount_cents',v_discount,'installments',cardinality(v_ids),'expires_at',p_expires_at));
end;
$$;
