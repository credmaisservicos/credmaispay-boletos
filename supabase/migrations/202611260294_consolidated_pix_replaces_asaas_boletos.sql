-- Aggregate payment methods can replace only locally tracked Asaas boletos.
create function private.installment_tracked_boleto(p_item public.installments)
returns boolean language sql stable set search_path = '' as $$
  select exists(select 1 from public.asaas_operations o
    where o.store_id=(p_item).store_id and o.kind='charge' and o.billing_type='BOLETO'
      and o.target_reference='installment:'||(p_item).id::text and o.state='created'
      and o.remote_id is not null and (p_item).provider_charge_id='asaas:'||o.environment||':'||o.remote_id);
$$;
revoke all on function private.installment_tracked_boleto(public.installments) from public, anon, authenticated;

create function private.installment_blocks_consolidated_payment(p_item public.installments, p_replace_boleto boolean)
returns boolean language sql stable set search_path = '' as $$
  select (
      ((p_item).boleto_url is not null or (p_item).digitable_line is not null
        or ((p_item).provider_charge_id is not null and (p_item).pix_copy_paste is null)
        or ((p_item).pix_copy_paste is not null and (p_item).pix_expires_at>now()))
      and not (p_replace_boleto and private.installment_tracked_boleto(p_item))
    ) or exists(select 1 from public.asaas_operations o
      where o.store_id=(p_item).store_id and o.kind='charge' and o.target_reference='installment:'||(p_item).id::text
        and o.state in ('creating','created','uncertain')
        and not (p_replace_boleto and o.billing_type='BOLETO' and o.state='created'
          and coalesce((p_item).provider_charge_id='asaas:'||o.environment||':'||o.remote_id,false)));
$$;
revoke all on function private.installment_blocks_consolidated_payment(public.installments,boolean) from public, anon, authenticated;

create function private.reserved_installment_boleto_ids(p_sale_id uuid, p_numbers integer[])
returns text[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(i.provider_charge_id order by i.installment_number),array[]::text[])
  from public.installments i
  where i.sale_id=p_sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null
    and (p_numbers is null or i.installment_number=any(p_numbers))
    and private.installment_tracked_boleto(i);
$$;
revoke all on function private.reserved_installment_boleto_ids(uuid,integer[]) from public, anon, authenticated;

-- Preserve the charge history for a delayed webhook, and clear only the confirmed charge.
create function public.reconcile_reserved_installment_boleto(p_reservation_id uuid,p_charge_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sale_id uuid;
  v_claim public.sale_payment_creations;
  v_item public.installments;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_charge_id is null or p_charge_id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid boleto reference' using errcode='22023';
  end if;

  select sale_id into v_sale_id from public.sale_payment_creations where reservation_id=p_reservation_id;
  perform 1 from public.sales where id=v_sale_id and status='active' for update;
  if not found then raise exception 'sale unavailable' using errcode='22023'; end if;
  select * into v_claim from public.sale_payment_creations
  where sale_id=v_sale_id and reservation_id=p_reservation_id and kind in ('payoff','bundle') and expires_at>now()
  for update;
  if not found then raise exception 'payment reservation expired' using errcode='22023'; end if;

  select i.* into v_item from public.installments i
  where i.sale_id=v_sale_id and i.provider_charge_id=p_charge_id
    and i.status not in ('paid','cancelled') and i.agreement_id is null
    and (v_claim.kind='payoff' or i.installment_number=any(v_claim.bundle_numbers))
  for update;
  if not found or not private.installment_tracked_boleto(v_item) then
    raise exception 'boleto does not match reservation' using errcode='22023';
  end if;

  update public.asaas_operations set state='closed',updated_at=now()
  where store_id=v_item.store_id and kind='charge' and target_reference='installment:'||v_item.id::text
    and billing_type='BOLETO' and state='created' and p_charge_id='asaas:'||environment||':'||remote_id;
  if not found then raise exception 'boleto operation changed' using errcode='22023'; end if;

  update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
  where id=v_item.id;
end;
$$;
revoke all on function public.reconcile_reserved_installment_boleto(uuid,text) from public, anon, authenticated;
grant execute on function public.reconcile_reserved_installment_boleto(uuid,text) to service_role;


create or replace function private.installment_bundle_eligible(p_item public.installments, p_today date)
returns boolean language sql stable set search_path = '' as $$
  select (p_item).installment_number between 1 and 48 and (p_item).status not in ('paid','cancelled')
    and (p_item).agreement_id is null and (p_item).due_on < p_today
    and not private.installment_blocks_consolidated_payment(p_item,true);
$$;

create or replace function public.reserve_sale_payoff(p_sale_id uuid,p_amount_cents bigint)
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
      and private.installment_blocks_consolidated_payment(i,true)
  ) then return jsonb_build_object('unavailable',true); end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number),array_agg(p.installment_id order by p.installment_number),
    sum(p.amount_cents+p.late_charges_cents),sum(p.discount_cents)
  into v_items,v_ids,v_original,v_discount from private.sale_payoff_items(v_sale.id,v_today) p;
  if v_items is null then return jsonb_build_object('unavailable',true); end if;
  v_amount := v_original-v_discount;
  if p_amount_cents is distinct from v_amount then return jsonb_build_object('unavailable',true); end if;
  select * into v_existing from public.sale_payoffs where sale_id=v_sale.id and status='open'
    and amount_cents=v_amount and charge_expires_at>now();
  if found and cardinality(private.reserved_installment_boleto_ids(v_sale.id,null))=0 then return jsonb_build_object('copyPaste',v_existing.pix_copy_paste,'expiresAt',v_existing.charge_expires_at,'amountCents',v_amount); end if;
  select charge_id into v_previous from public.sale_payoffs where sale_id=v_sale.id order by created_at desc limit 1;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  insert into public.sale_payment_creations(sale_id,kind,expires_at)
  values(v_sale.id,'payoff',now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',v_amount,'previous_charge_id',v_previous,
    'boleto_charge_ids',private.reserved_installment_boleto_ids(v_sale.id,null));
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
      and private.installment_blocks_consolidated_payment(i,false)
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

create or replace function public.reserve_installment_bundle(p_sale_id uuid,p_numbers integer[])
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
  if v_quote->>'pix_copy_paste' is not null and v_expires>now()
    and cardinality(private.reserved_installment_boleto_ids(v_sale.id,v_numbers))=0 then
    return jsonb_build_object('copyPaste',v_quote->>'pix_copy_paste','expiresAt',v_expires,
      'amountCents',(v_quote->>'amount_cents')::bigint,'numbers',v_numbers);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,bundle_numbers,expires_at)
  values(v_sale.id,'bundle',v_numbers,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',(v_quote->>'amount_cents')::bigint,
    'previous_charge_id',v_quote->>'last_charge_id','numbers',v_numbers,
    'boleto_charge_ids',private.reserved_installment_boleto_ids(v_sale.id,v_numbers));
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
  perform 1 from public.installments i where i.sale_id=v_sale.id and i.id=any(v_ids) order by i.installment_number for update;
  if exists(select 1 from public.installments i where i.sale_id=v_sale.id and i.id=any(v_ids)
    and private.installment_blocks_consolidated_payment(i,false)) then
    raise exception 'installment payment is active' using errcode='22023';
  end if;
  update public.installment_bundles set status='replaced' where sale_id=v_sale.id and status='open'
    and (charge_expires_at<=now() or installment_ids=v_ids);
  insert into public.installment_bundles(store_id,sale_id,amount_cents,installment_ids,items,charge_id,pix_copy_paste,charge_expires_at)
  values(v_sale.store_id,v_sale.id,p_amount_cents,v_ids,v_quote->'items',p_charge_id,p_copy_paste,p_expires_at);
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,null,'bundle.pix_created',
    jsonb_build_object('sale_id',v_sale.id,'amount_cents',p_amount_cents,'installments',cardinality(v_ids),'expires_at',p_expires_at));
end;
$$;

create or replace function public.claim_asaas_operation(p_store uuid,p_environment text,p_kind text,p_key text,p_reference text,
 p_hash text,p_amount bigint,p_billing text,p_external text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v public.asaas_operations;
  v_rejected public.asaas_operations;
  v_generation uuid;
  v_key text;
  v_external text;
  v_sale_id uuid;
  v_installment_id uuid;
  v_reference_kind text;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_environment||':'||p_kind||':'||p_reference,0));
  if p_kind='charge' and p_reference ~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_reference_kind:=split_part(p_reference,':',1);
    if v_reference_kind='installment' then
      v_installment_id:=split_part(p_reference,':',2)::uuid;
      select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id
        where i.id=v_installment_id for update of s;
    elsif v_reference_kind='agreement_installment' then
      v_installment_id:=split_part(p_reference,':',2)::uuid;
      select s.id into v_sale_id from public.agreement_installments ai
        join public.agreements a on a.id=ai.agreement_id join public.sales s on s.id=a.sale_id
        where ai.id=v_installment_id for update of s;
    else
      v_sale_id:=split_part(p_reference,':',2)::uuid;
      perform 1 from public.sales where id=v_sale_id for update;
    end if;
    if v_reference_kind='installment' and v_sale_id is not null and exists (
      select 1 from public.installments i where i.id=v_installment_id and (
        exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale_id and c.expires_at>now()
          and (c.kind='payoff' or (c.kind='bundle' and i.installment_number=any(c.bundle_numbers))))
        or exists(select 1 from public.sale_payoffs p where p.sale_id=v_sale_id and p.status='open' and p.charge_expires_at>now())
        or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open'
          and b.charge_expires_at>now() and i.id=any(b.installment_ids))
      )
    ) then
      raise exception 'consolidated payment in progress' using errcode='55P03';
    end if;
    if v_sale_id is not null and exists(select 1 from public.sale_payment_creations c
      where c.sale_id=v_sale_id and c.expires_at>now()
        and (c.kind='payment_proof' or (c.kind='manual_writeoff'
          and (v_installment_id is null or c.installment_id=v_installment_id or c.installment_id is null)))) then
      if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale_id and c.kind='manual_writeoff' and c.expires_at>now()) then
        raise exception 'manual payment write-off in progress' using errcode='55P03';
      end if;
      raise exception 'payment proof is under review' using errcode='55P03';
    end if;
    if v_sale_id is not null and exists(select 1 from public.customer_requests r
      where r.sale_id=v_sale_id and r.kind='comprovante' and r.status='open') then
      raise exception 'payment proof is under review' using errcode='55P03';
    end if;
  end if;
  select * into v from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference
    and state in ('creating','created','uncertain') for update;
  if found then
    if v.store_id<>p_store or v.request_hash<>p_hash or v.amount_cents<>p_amount or v.billing_type is distinct from p_billing then
      raise exception 'active operation differs; reconcile or cancel at Asaas first' using errcode='22023';
    end if;
    return to_jsonb(v)||jsonb_build_object('owner',false);
  end if;

  select id into v_generation from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference and state='closed' order by created_at desc,id desc limit 1;
  v_key:=p_key||case when v_generation is null then '' else ':'||v_generation::text end;
  v_external:=p_external||case when v_generation is null then '' else ':'||v_generation::text end;

  -- Reuse the latest definite rejection only for the exact same request. A changed payload gets a
  -- fresh operation key and external reference; uncertainty or a remote payment ID always blocks.
  select * into v_rejected from public.asaas_operations
    where environment=p_environment and kind=p_kind and target_reference=p_reference and state='rejected'
      and (operation_key=v_key or left(operation_key,length(v_key)+1)=v_key||':')
    order by created_at desc,id desc limit 1 for update;
  if found then
    if v_rejected.store_id<>p_store then raise exception 'operation belongs to another store' using errcode='22023'; end if;
    if v_rejected.remote_id is not null then raise exception 'rejected operation has remote payment; reconcile first' using errcode='22023'; end if;
    if v_rejected.request_hash=p_hash then
      if v_rejected.amount_cents<>p_amount or v_rejected.billing_type is distinct from p_billing then
        raise exception 'request hash does not match payment details' using errcode='22023';
      end if;
      update public.asaas_operations set state='creating',creator=gen_random_uuid(),updated_at=now()
        where id=v_rejected.id and state='rejected' and remote_id is null returning * into v;
      if not found then raise exception 'operation already claimed' using errcode='55P03'; end if;
      return to_jsonb(v)||jsonb_build_object('owner',true);
    end if;
    v_key:=v_key||':'||v_rejected.id::text;
    v_external:=v_external||':'||v_rejected.id::text;
  end if;

  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference)
  values(p_store,p_environment,p_kind,v_key,p_reference,p_hash,p_amount,p_billing,v_external)
  on conflict(environment,kind,operation_key) do nothing
  returning * into v;
  if not found then raise exception 'operation already claimed' using errcode='55P03'; end if;
  return to_jsonb(v)||jsonb_build_object('owner',true);
end
$$;
revoke all on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) to service_role;
