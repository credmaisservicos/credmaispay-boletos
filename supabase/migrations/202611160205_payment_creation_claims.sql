-- Serialize external charge creation per sale so payment methods cannot race each other.
create table public.sale_payment_creations (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  reservation_id uuid not null unique default gen_random_uuid(),
  kind text not null check (kind in ('installment', 'payoff', 'boleto', 'bundle')),
  installment_id uuid references public.installments(id) on delete cascade,
  bundle_numbers integer[],
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (
    (kind in ('installment', 'boleto') and installment_id is not null and bundle_numbers is null)
    or (kind = 'payoff' and installment_id is null and bundle_numbers is null)
    or (kind = 'bundle' and installment_id is null and bundle_numbers is not null and cardinality(bundle_numbers) between 2 and 48)
  )
);
alter table public.sale_payment_creations enable row level security;
revoke all on public.sale_payment_creations from public, anon, authenticated;

create function private.guard_customer_payment_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind='comprovante' and new.status='open' and new.sale_id is not null then
    perform 1 from public.sales where id=new.sale_id for update;
    if exists(select 1 from public.sale_payment_creations c where c.sale_id=new.sale_id and c.expires_at>now()) then
      raise exception 'payment creation in progress' using errcode='22023';
    end if;
    if exists(select 1 from public.sale_payoffs p where p.sale_id=new.sale_id and p.status='open' and p.charge_expires_at>now())
      or exists(select 1 from public.installment_bundles b where b.sale_id=new.sale_id and b.status='open' and b.charge_expires_at>now())
      or exists(select 1 from public.installments i where i.sale_id=new.sale_id and i.status not in ('paid','cancelled')
        and (i.pix_copy_paste is not null and i.pix_expires_at>now() or i.provider_charge_id is not null)) then
      raise exception 'payment already active' using errcode='22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_customer_payment_proof() from public, anon, authenticated;
create trigger customer_payment_proof_guard before insert or update of kind,status,sale_id on public.customer_requests
  for each row execute function private.guard_customer_payment_proof();

create or replace function private.bundle_quote(p_sale_id uuid, p_numbers integer[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_numbers integer[]; v_sale record; v_items jsonb; v_ids uuid[]; v_total bigint; v_count integer;
  v_charge public.installment_bundles; v_last text;
begin
  select array_agg(distinct n order by n) into v_numbers from unnest(p_numbers) as n where n between 1 and 48;
  if p_numbers is null or v_numbers is null or cardinality(v_numbers) <> cardinality(p_numbers) or cardinality(v_numbers) < 2 then return null; end if;
  select s.id, a.protocol, c.full_name, c.cpf, c.email into v_sale
  from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
  where s.id=p_sale_id and s.status='active';
  if not found
    or exists(select 1 from public.customer_requests r where r.sale_id=p_sale_id and r.kind='comprovante' and r.status='open')
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_sale_id and p.status='open' and p.charge_expires_at>now()) then return null; end if;
  select jsonb_agg(jsonb_build_object('installment_id',x.id,'installment_number',x.installment_number,'due_on',x.due_on,
           'amount_cents',x.amount_cents,'late_charges_cents',x.late,'pay_cents',x.amount_cents+x.late) order by x.installment_number),
         array_agg(x.id order by x.installment_number),sum(x.amount_cents+x.late),count(*)
    into v_items,v_ids,v_total,v_count
  from (
    select i.id,i.installment_number,i.due_on,i.amount_cents,private.late_charges_cents(i.amount_cents,i.due_on,v_today) as late
    from public.installments i
    where i.sale_id=v_sale.id and i.installment_number=any(v_numbers) and i.status not in ('paid','cancelled')
      and i.agreement_id is null and i.due_on<v_today and i.boleto_url is null and i.digitable_line is null
      and not (i.provider_charge_id is not null and i.pix_copy_paste is null)
      and not (i.pix_copy_paste is not null and i.pix_expires_at>now())
  ) x;
  if v_count is distinct from cardinality(v_numbers) then return null; end if;
  select * into v_charge from public.installment_bundles
  where sale_id=v_sale.id and status='open' and installment_ids=v_ids and amount_cents=v_total and charge_expires_at>now();
  if not found and exists(select 1 from public.installment_bundles where sale_id=v_sale.id and status='open' and charge_expires_at>now()) then return null; end if;
  select charge_id into v_last from public.installment_bundles where sale_id=v_sale.id and installment_ids=v_ids order by created_at desc limit 1;
  return jsonb_build_object(
    'sale_id',v_sale.id,'protocol',v_sale.protocol,'payer_name',v_sale.full_name,'payer_cpf',v_sale.cpf,'payer_email',v_sale.email,
    'numbers',to_jsonb(v_numbers),'items',v_items,'amount_cents',v_total,'last_charge_id',v_last,
    'pix_copy_paste',v_charge.pix_copy_paste,'pix_expires_at',v_charge.charge_expires_at);
end;
$$;

create function public.reserve_installment_pix(p_installment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale_id uuid; v_sale public.sales; v_item public.installments; v_result jsonb; v_claim uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_amount bigint;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.installments where id = p_installment_id;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_sale from public.sales where id = v_sale_id for update;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_item from public.installments where id = p_installment_id for update;
  if not found or v_item.sale_id is distinct from v_sale.id then return jsonb_build_object('unavailable', true); end if;
  v_result := public.complete_installment_pix('installment', p_installment_id);
  if v_result is not null then return v_result; end if;
  delete from public.sale_payment_creations where sale_id = v_sale.id and expires_at <= now();
  if exists (select 1 from public.sale_payment_creations c where c.sale_id = v_sale.id) then return jsonb_build_object('busy', true); end if;
  if v_sale.status <> 'active' or v_item.status in ('paid','cancelled') or v_item.agreement_id is not null then
    return jsonb_build_object('unavailable', true);
  end if;
  v_amount := v_item.amount_cents + case when v_item.due_on < v_today then private.late_charges_cents(v_item.amount_cents, v_item.due_on, v_today) else 0 end;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale.id,'installment',v_item.id,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',v_amount,'previous_charge_id',v_item.provider_charge_id);
end;
$$;
revoke all on function public.reserve_installment_pix(uuid) from public, anon, authenticated;
grant execute on function public.reserve_installment_pix(uuid) to service_role;

create function public.reserve_sale_payoff(p_sale_id uuid,p_amount_cents bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales; v_claim uuid; v_amount bigint; v_original bigint; v_discount bigint;
  v_items jsonb; v_ids uuid[]; v_existing public.sale_payoffs; v_previous text; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' or exists(select 1 from public.agreements g where g.sale_id=p_sale_id and g.status='active') then
    return jsonb_build_object('unavailable',true);
  end if;
  if exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open') then
    return jsonb_build_object('unavailable',true);
  end if;
  if exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open' and b.charge_expires_at>now()) then
    return jsonb_build_object('unavailable',true);
  end if;
  perform 1 from public.installments where sale_id=v_sale.id order by installment_number for update;
  if exists(
    select 1 from public.installments i where i.sale_id=v_sale.id and i.status not in ('paid','cancelled') and i.agreement_id is null
      and (i.boleto_url is not null or i.digitable_line is not null
        or (i.provider_charge_id is not null and i.pix_copy_paste is null)
        or (i.pix_copy_paste is not null and i.pix_expires_at>now()))
  ) then return jsonb_build_object('unavailable',true); end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number),array_agg(p.installment_id order by p.installment_number),
    sum(p.amount_cents+p.late_charges_cents),sum(p.discount_cents)
  into v_items,v_ids,v_original,v_discount from private.sale_payoff_items(v_sale.id,v_today) p;
  if v_items is null then return jsonb_build_object('unavailable',true); end if;
  v_amount := v_original-v_discount;
  if p_amount_cents is distinct from v_amount then return jsonb_build_object('unavailable',true); end if;
  select * into v_existing from public.sale_payoffs where sale_id=v_sale.id and status='open'
    and amount_cents=v_amount and charge_expires_at>now();
  if found then return jsonb_build_object('copyPaste',v_existing.pix_copy_paste,'expiresAt',v_existing.charge_expires_at,'amountCents',v_amount); end if;
  select charge_id into v_previous from public.sale_payoffs where sale_id=v_sale.id order by created_at desc limit 1;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  insert into public.sale_payment_creations(sale_id,kind,expires_at)
  values(v_sale.id,'payoff',now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',v_amount,'previous_charge_id',v_previous);
end;
$$;
revoke all on function public.reserve_sale_payoff(uuid,bigint) from public, anon, authenticated;
grant execute on function public.reserve_sale_payoff(uuid,bigint) to service_role;

create function public.reserve_installment_boleto(p_installment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_sale public.sales; v_item public.installments; v_claim uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then return jsonb_build_object('unavailable',true); end if;
  select * into v_sale from public.sales where id=v_sale_id for update;
  if not found then return jsonb_build_object('unavailable',true); end if;
  select * into v_item from public.installments where id=p_installment_id for update;
  if not found or v_item.sale_id is distinct from v_sale.id then return jsonb_build_object('unavailable',true); end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  if v_sale.status<>'active' or v_item.status in ('paid','cancelled') or v_item.agreement_id is not null
    or exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open'
      and b.charge_expires_at>now() and v_item.id=any(b.installment_ids))
    or (v_item.boleto_url is not null and coalesce(v_item.provider_charge_id,'') not like 'asaas:%')
    or (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null and v_item.boleto_url is null)
    or (v_item.pix_copy_paste is not null and v_item.pix_expires_at>now()) then
    return jsonb_build_object('unavailable',true);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale.id,'boleto',v_item.id,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim);
end;
$$;
revoke all on function public.reserve_installment_boleto(uuid) from public, anon, authenticated;
grant execute on function public.reserve_installment_boleto(uuid) to service_role;

create function public.reserve_installment_bundle(p_sale_id uuid,p_numbers integer[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_claim uuid; v_quote jsonb; v_numbers integer[]; v_expires timestamptz;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' then return jsonb_build_object('unavailable',true); end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  v_quote := private.bundle_quote(v_sale.id,p_numbers);
  if v_quote is null then return jsonb_build_object('unavailable',true); end if;
  select array_agg(value::integer order by ordinality) into v_numbers
  from jsonb_array_elements_text(v_quote->'numbers') with ordinality as numbers(value,ordinality);
  v_expires := nullif(v_quote->>'pix_expires_at','')::timestamptz;
  if v_quote->>'pix_copy_paste' is not null and v_expires>now() then
    return jsonb_build_object('copyPaste',v_quote->>'pix_copy_paste','expiresAt',v_expires,
      'amountCents',(v_quote->>'amount_cents')::bigint,'numbers',v_numbers);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,bundle_numbers,expires_at)
  values(v_sale.id,'bundle',v_numbers,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',(v_quote->>'amount_cents')::bigint,
    'previous_charge_id',v_quote->>'last_charge_id','numbers',v_numbers);
end;
$$;
revoke all on function public.reserve_installment_bundle(uuid,integer[]) from public,anon,authenticated;
grant execute on function public.reserve_installment_bundle(uuid,integer[]) to service_role;

create function public.release_sale_payment_creation(p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.sale_payment_creations where reservation_id=p_reservation_id;
  if found then perform 1 from public.sales where id=v_sale_id for update; end if;
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
revoke all on function public.release_sale_payment_creation(uuid) from public, anon, authenticated;
grant execute on function public.release_sale_payment_creation(uuid) to service_role;

create function public.attach_reserved_installment_pix(p_installment_id uuid,p_reservation_id uuid,p_charge_id text,
  p_copy_paste text,p_expires_at timestamptz,p_amount_cents bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform 1 from public.sales s join public.installments i on i.sale_id=s.id where i.id=p_installment_id for update of s;
  if not exists(select 1 from public.sale_payment_creations c join public.installments i on i.sale_id=c.sale_id
    where c.reservation_id=p_reservation_id and c.kind='installment' and c.installment_id=p_installment_id and c.expires_at>now()) then
    return jsonb_build_object('unavailable',true);
  end if;
  v_result := public.complete_installment_pix('installment',p_installment_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
  return v_result;
end;
$$;
revoke all on function public.attach_reserved_installment_pix(uuid,uuid,text,text,timestamptz,bigint) from public, anon, authenticated;
grant execute on function public.attach_reserved_installment_pix(uuid,uuid,text,text,timestamptz,bigint) to service_role;

create function public.attach_reserved_sale_payoff_charge(p_sale_id uuid,p_reservation_id uuid,p_charge_id text,p_copy_paste text,p_expires_at timestamptz,p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform 1 from public.sales where id=p_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations c where c.reservation_id=p_reservation_id and c.sale_id=p_sale_id
    and c.kind='payoff' and c.expires_at>now()) then raise exception 'payment creation reservation expired' using errcode='22023'; end if;
  perform public.attach_sale_payoff_charge(p_sale_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
revoke all on function public.attach_reserved_sale_payoff_charge(uuid,uuid,text,text,timestamptz,bigint) from public, anon, authenticated;
grant execute on function public.attach_reserved_sale_payoff_charge(uuid,uuid,text,text,timestamptz,bigint) to service_role;

create function public.attach_reserved_asaas_boleto(p_reservation_id uuid,p_id uuid,p_charge text,p_url text,p_line text,p_amount bigint,p_copy text,p_expiry timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select sale_id into v_sale_id from public.installments where id=p_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations c where c.reservation_id=p_reservation_id and c.sale_id=v_sale_id
    and c.installment_id=p_id and c.kind='boleto' and c.expires_at>now()) then
    raise exception 'payment creation reservation expired' using errcode='22023';
  end if;
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
  perform public.attach_asaas_boleto('installment',p_id,p_charge,p_url,p_line,p_amount,p_copy,p_expiry);
end;
$$;
revoke all on function public.attach_reserved_asaas_boleto(uuid,uuid,text,text,text,bigint,text,timestamptz) from public, anon, authenticated;
grant execute on function public.attach_reserved_asaas_boleto(uuid,uuid,text,text,text,bigint,text,timestamptz) to service_role;

-- Manual and Asaas boleto writers take the same sale lock and cannot interleave with a Pix/payoff reservation.
create or replace function public.register_installment_boleto(p_installment_id uuid,p_boleto_url text,p_digitable_line text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_sale public.sales; v_installment public.installments; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url)>2048 or length(coalesce(p_digitable_line,''))>120 then
    raise exception 'invalid boleto details' using errcode='22023';
  end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  select * into v_sale from public.sales where id=v_sale_id for update;
  if not found then raise exception 'sale not found' using errcode='P0002'; end if;
  select * into v_installment from public.installments where id=p_installment_id for update;
  if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id and c.expires_at>now()) then
    raise exception 'payment creation in progress' using errcode='22023';
  end if;
  if v_installment.status not in ('scheduled','overdue','failed') or v_installment.boleto_url is not null or v_installment.digitable_line is not null
    or v_installment.provider_charge_id is not null or v_installment.pix_copy_paste is not null
    or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open'
      and b.charge_expires_at>now() and v_installment.id=any(b.installment_ids))
    or exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open') then
    raise exception 'installment already has a payment or cannot issue a boleto' using errcode='22023';
  end if;
  update public.installments set status=case when v_installment.status='overdue' then 'overdue' else 'issued' end,
    boleto_url=p_boleto_url,digitable_line=nullif(trim(p_digitable_line),''),issued_at=now() where id=v_installment.id;
  select application_id into v_application_id from public.sales where id=v_installment.sale_id and store_id=v_installment.store_id;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_installment.store_id,v_application_id,(select auth.uid()),'boleto.registered',
    jsonb_build_object('installment_id',v_installment.id,'installment_number',v_installment.installment_number,'registered_by','operator'));
end;
$$;

create or replace function public.attach_asaas_boleto(p_kind text,p_id uuid,p_charge text,p_url text,p_line text,p_amount bigint,p_copy text,p_expiry timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_current text; v_amount bigint; v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_charge !~ '^asaas:(production|sandbox):pay_[A-Za-z0-9_-]+$' or p_url !~ '^https://' or length(p_url)>2048 or length(coalesce(p_line,''))>120 or p_amount is null or p_amount<=0 then
    raise exception 'invalid boleto' using errcode='22023';
  end if;
  if p_kind='installment' then
    select sale_id into v_sale_id from public.installments where id=p_id;
    if not found then raise exception 'installment not found' using errcode='P0002'; end if;
    perform 1 from public.sales where id=v_sale_id for update;
    select i.store_id,i.provider_charge_id,i.amount_cents into v_store,v_current,v_amount from public.installments i
      join public.sales s on s.id=i.sale_id where i.id=p_id and i.status not in ('paid','cancelled') and i.agreement_id is null and s.status='active' for update of i;
    if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale_id and c.expires_at>now()) then
      raise exception 'payment creation in progress' using errcode='22023';
    end if;
    if exists(select 1 from public.customer_requests r where r.sale_id=v_sale_id and r.kind='comprovante' and r.status='open') then
      raise exception 'payment proof is under review' using errcode='22023';
    end if;
    if exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open'
      and b.charge_expires_at>now() and p_id=any(b.installment_ids)) then
      raise exception 'installment bundle is active' using errcode='22023';
    end if;
  elsif p_kind='agreement_installment' then
    select i.store_id,i.pix_charge_id,i.amount_cents into v_store,v_current,v_amount from public.agreement_installments i
      join public.agreements a on a.id=i.agreement_id join public.sales s on s.id=a.sale_id
      where i.id=p_id and i.status='open' and a.status='active' and s.status='active' for update of i;
  elsif p_kind='fee' then
    select store_id,charge_id,amount_cents into v_store,v_current,v_amount from public.store_fees where id=p_id and status='open' for update;
  else raise exception 'invalid kind' using errcode='22023'; end if;
  if v_store is null or p_amount<v_amount then raise exception 'debt changed' using errcode='22023'; end if;
  if v_current is not null and v_current<>p_charge and not exists(
    select 1 from public.asaas_operations where remote_id=split_part(v_current,':',3) and environment=split_part(v_current,':',2) and kind='charge'
      and store_id=v_store and target_reference=p_kind||':'||p_id::text and state='closed' and v_current like 'asaas:%'
  ) then raise exception 'previous charge cancellation not verified' using errcode='22023'; end if;
  if not exists(select 1 from public.asaas_operations where remote_id=split_part(p_charge,':',3) and environment=split_part(p_charge,':',2)
    and kind='charge' and store_id=v_store and billing_type='BOLETO' and amount_cents=p_amount and state='created') then raise exception 'unverified Asaas charge' using errcode='22023'; end if;
  perform private.remember_bank_charge(p_charge,p_kind,p_id,v_store,p_amount,p_expiry);
  if p_kind='installment' then
    update public.installments set provider_charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,status='issued',issued_at=coalesce(issued_at,now()),pix_copy_paste=p_copy,pix_expires_at=p_expiry where id=p_id;
  elsif p_kind='agreement_installment' then
    update public.agreement_installments set pix_charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,pix_copy_paste=p_copy,pix_expires_at=p_expiry where id=p_id;
  else
    update public.store_fees set charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,pix_copy_paste=p_copy,charge_expires_at=p_expiry where id=p_id;
  end if;
end;
$$;

create or replace function public.attach_installment_bundle_charge(p_sale_id uuid,p_numbers integer[],p_charge_id text,p_copy_paste text,p_expires_at timestamptz,p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_quote jsonb; v_numbers integer[]; v_ids uuid[];
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' then raise exception 'sale is not payable' using errcode='22023'; end if;
  if exists(select 1 from public.installment_bundles where sale_id=v_sale.id and charge_id=p_charge_id) then return; end if;
  if p_charge_id is null or length(p_charge_id)>120 or p_copy_paste is null or length(p_copy_paste)>1000
    or p_expires_at is null or p_expires_at<=now() or p_expires_at>now()+interval '4 days' then
    raise exception 'invalid charge details' using errcode='22023';
  end if;
  v_quote:=private.bundle_quote(v_sale.id,p_numbers);
  if v_quote is null then raise exception 'nothing to pay' using errcode='22023'; end if;
  select array_agg(value::integer order by ordinality) into v_numbers
  from jsonb_array_elements_text(v_quote->'numbers') with ordinality as numbers(value,ordinality);
  select array_agg((item->>'installment_id')::uuid order by (item->>'installment_number')::integer) into v_ids
  from jsonb_array_elements(v_quote->'items') as items(item);
  if p_amount_cents is distinct from (v_quote->>'amount_cents')::bigint then raise exception 'bundle amount changed' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id and c.kind='bundle'
    and c.bundle_numbers=v_numbers and c.expires_at>now()) then raise exception 'bundle reservation expired' using errcode='22023'; end if;
  update public.installment_bundles set status='replaced' where sale_id=v_sale.id and status='open'
    and (charge_expires_at<=now() or installment_ids=v_ids);
  insert into public.installment_bundles(store_id,sale_id,amount_cents,installment_ids,items,charge_id,pix_copy_paste,charge_expires_at)
  values(v_sale.store_id,v_sale.id,p_amount_cents,v_ids,v_quote->'items',p_charge_id,p_copy_paste,p_expires_at);
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,null,'bundle.pix_created',
    jsonb_build_object('sale_id',v_sale.id,'amount_cents',p_amount_cents,'installments',cardinality(v_ids),'expires_at',p_expires_at));
end;
$$;
revoke all on function public.attach_installment_bundle_charge(uuid,integer[],text,text,timestamptz,bigint) from public,anon,authenticated;
grant execute on function public.attach_installment_bundle_charge(uuid,integer[],text,text,timestamptz,bigint) to service_role;

create function public.attach_reserved_installment_bundle_charge(p_sale_id uuid,p_reservation_id uuid,p_numbers integer[],p_charge_id text,
  p_copy_paste text,p_expires_at timestamptz,p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform 1 from public.sales where id=p_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations c where c.reservation_id=p_reservation_id and c.sale_id=p_sale_id
    and c.kind='bundle' and c.bundle_numbers=(select array_agg(n order by n) from (select distinct x as n from unnest(p_numbers) as x) normalized)
    and c.expires_at>now()) then raise exception 'bundle reservation expired' using errcode='22023'; end if;
  perform public.attach_installment_bundle_charge(p_sale_id,p_numbers,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
revoke all on function public.attach_reserved_installment_bundle_charge(uuid,uuid,integer[],text,text,timestamptz,bigint) from public,anon,authenticated;
grant execute on function public.attach_reserved_installment_bundle_charge(uuid,uuid,integer[],text,text,timestamptz,bigint) to service_role;
