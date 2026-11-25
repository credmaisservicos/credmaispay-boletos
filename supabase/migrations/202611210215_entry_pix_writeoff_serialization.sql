-- Entry charges and manual write-offs share the sale-level payment creation claim.
alter table public.sale_payment_creations drop constraint if exists sale_payment_creations_kind_check;
alter table public.sale_payment_creations add constraint sale_payment_creations_kind_check
  check (kind in ('installment', 'payoff', 'boleto', 'bundle', 'entry', 'manual_writeoff'));
alter table public.sale_payment_creations drop constraint if exists sale_payment_creations_check;
alter table public.sale_payment_creations add constraint sale_payment_creations_check check (
  (kind in ('installment', 'boleto') and installment_id is not null and bundle_numbers is null)
  or (kind = 'manual_writeoff' and bundle_numbers is null)
  or (kind in ('payoff', 'entry') and installment_id is null and bundle_numbers is null)
  or (kind = 'bundle' and installment_id is null and bundle_numbers is not null and cardinality(bundle_numbers) between 2 and 48)
);

-- The scheduled Pix Automatic worker creates installment charges without using a UI reservation. Serialize its
-- Asaas operation claim against manual write-offs so a charge cannot appear after the operator cancels charges.
create or replace function public.claim_asaas_operation(p_store uuid,p_environment text,p_kind text,p_key text,p_reference text,
 p_hash text,p_amount bigint,p_billing text,p_external text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v public.asaas_operations;
  v_generation uuid;
  v_key text;
  v_external text;
  v_sale_id uuid;
  v_installment_id uuid;
  v_reference_kind text;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_environment||':'||p_kind||':'||p_reference,0));
  if p_kind='charge' and p_reference ~* '^(installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_reference_kind:=split_part(p_reference,':',1);
    if v_reference_kind='installment' then
      v_installment_id:=split_part(p_reference,':',2)::uuid;
      select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id
        where i.id=v_installment_id for update of s;
    else
      v_sale_id:=split_part(p_reference,':',2)::uuid;
      perform 1 from public.sales where id=v_sale_id for update;
    end if;
    if v_sale_id is not null and exists(select 1 from public.sale_payment_creations c
      where c.sale_id=v_sale_id and c.kind='manual_writeoff' and c.expires_at>now()
        and (v_installment_id is null or c.installment_id=v_installment_id or c.installment_id is null)) then
      raise exception 'manual payment write-off in progress' using errcode='55P03';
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
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference)
  values(p_store,p_environment,p_kind,v_key,p_reference,p_hash,p_amount,p_billing,v_external)
  on conflict(environment,kind,operation_key) do update set state='creating',creator=gen_random_uuid(),updated_at=now()
  where asaas_operations.state='rejected' and asaas_operations.request_hash=excluded.request_hash
  returning * into v;
  if not found then raise exception 'operation already closed' using errcode='22023'; end if;
  return to_jsonb(v)||jsonb_build_object('owner',true);
end
$$;
revoke all on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) to service_role;

create function public.reserve_entry_payment(p_sale_id uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_auth public.pix_automatic_authorizations; v_reservation uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_method not in ('customer_pix', 'card', 'store_pix', 'pix_auto') then raise exception 'invalid entry method' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.entry_status<>'pending' or v_sale.entry_cents<=0 then
    return jsonb_build_object('unavailable',true);
  end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  select * into v_auth from public.pix_automatic_authorizations
    where sale_id=v_sale.id and status in ('created','active') order by created_at desc limit 1 for update;
  if found then
    if p_method='pix_auto' and (v_auth.status='active' or v_auth.expires_at>now()) then return jsonb_build_object('active',true); end if;
    if p_method<>'pix_auto' and v_auth.status='active' then return jsonb_build_object('active_authorization',true); end if;
  end if;
  if p_method<>'pix_auto' and v_auth.id is null and v_sale.entry_charge_id is not null
    and v_sale.entry_charge_expires_at>now() and coalesce(v_sale.entry_charge_method,'customer_pix')=p_method then
    return jsonb_build_object('active',true);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,expires_at)
  values(v_sale.id,'entry',now()+interval '10 minutes') returning reservation_id into v_reservation;
  return jsonb_build_object('reservation_id',v_reservation,'entry_charge_id',v_sale.entry_charge_id,
    'entry_charge_method',v_sale.entry_charge_method,'entry_charge_expires_at',v_sale.entry_charge_expires_at,'authorization_id',v_auth.id,
    'authorization_remote_id',v_auth.remote_id,'authorization_status',v_auth.status);
end;
$$;
revoke all on function public.reserve_entry_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_entry_payment(uuid,text) to service_role;

create function public.attach_reserved_entry_charge(p_sale_id uuid,p_reservation_id uuid,p_charge_id text,p_copy_paste text,
  p_expires_at timestamptz,p_method text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform 1 from public.sales where id=p_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id
    and kind='entry' and expires_at>now()) then raise exception 'entry reservation expired' using errcode='22023'; end if;
  perform public.attach_entry_charge(p_sale_id,p_charge_id,p_copy_paste,p_expires_at,p_method);
  delete from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id;
end;
$$;
revoke all on function public.attach_reserved_entry_charge(uuid,uuid,text,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.attach_reserved_entry_charge(uuid,uuid,text,text,timestamptz,text) to service_role;

create function public.attach_pix_automatic_entry_authorization(p_sale_id uuid,p_reservation_id uuid,p_environment text,
  p_remote_id text,p_frequency text,p_value_cents bigint,p_customer_id text,p_copy_paste text,p_expires_at timestamptz,p_conciliation_identifier text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.entry_status<>'pending' or v_sale.entry_cents<=0 then
    raise exception 'entry is not payable' using errcode='22023';
  end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id
    and kind='entry' and expires_at>now()) then raise exception 'entry reservation expired' using errcode='22023'; end if;
  if exists(select 1 from public.pix_automatic_authorizations where sale_id=p_sale_id and status in ('created','active')) then
    raise exception 'previous authorization is still active' using errcode='22023';
  end if;
  if p_environment not in ('sandbox','production') or p_remote_id is null or length(p_remote_id) not between 1 and 120
    or p_frequency not in ('WEEKLY','MONTHLY') or p_value_cents is null or p_value_cents<=0
    or p_customer_id is null or length(p_customer_id) not between 1 and 120
    or p_copy_paste is null or length(p_copy_paste) not between 1 and 1000
    or p_expires_at is null or p_expires_at<=now() or p_expires_at>now()+interval '4 days'
    or p_conciliation_identifier is null or length(p_conciliation_identifier) not between 1 and 120 then
    raise exception 'invalid authorization details' using errcode='22023';
  end if;
  insert into public.pix_automatic_authorizations(sale_id,store_id,environment,remote_id,frequency,value_cents,
    customer_id,copy_paste,expires_at,conciliation_identifier)
  values(v_sale.id,v_sale.store_id,p_environment,p_remote_id,p_frequency,p_value_cents,p_customer_id,p_copy_paste,p_expires_at,p_conciliation_identifier)
  returning id into v_id;
  delete from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id;
  return v_id;
end;
$$;
revoke all on function public.attach_pix_automatic_entry_authorization(uuid,uuid,text,text,text,bigint,text,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.attach_pix_automatic_entry_authorization(uuid,uuid,text,text,text,bigint,text,text,timestamptz,text) to service_role;

create function public.reserve_manual_payment_writeoff(p_kind text,p_id uuid,p_paid_on date,p_received_cents bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_sale public.sales; v_installment public.installments; v_claim uuid; v_charges jsonb; v_authorizations jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 then raise exception 'invalid payment date' using errcode='22023'; end if;
  if p_kind='installment' then
    select sale_id into v_sale_id from public.installments where id=p_id;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_sale from public.sales where id=v_sale_id for update;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_installment from public.installments where id=p_id for update;
    if not found or v_installment.sale_id<>v_sale.id or v_installment.status in ('paid','cancelled') then return jsonb_build_object('unavailable',true); end if;
    v_received:=coalesce(p_received_cents,v_installment.amount_cents+private.late_charges_cents(v_installment.amount_cents,v_installment.due_on,p_paid_on));
    if v_received<v_installment.amount_cents or v_received>v_installment.amount_cents*3 then raise exception 'received amount out of range' using errcode='22023'; end if;
  elsif p_kind='entry' then
    if p_received_cents is not null then raise exception 'entry received amount is not supported' using errcode='22023'; end if;
    select * into v_sale from public.sales where id=p_id for update;
    if not found or v_sale.entry_status<>'pending' then return jsonb_build_object('unavailable',true); end if;
    v_sale_id:=v_sale.id;
  else raise exception 'invalid payment kind' using errcode='22023'; end if;
  delete from public.sale_payment_creations where sale_id=v_sale_id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id) then return jsonb_build_object('busy',true); end if;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale_id,'manual_writeoff',case when p_kind='installment' then p_id end,now()+interval '10 minutes') returning reservation_id into v_claim;
  if p_kind='installment' then
    if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.state in ('creating','created','uncertain')
      and o.remote_id is null and (
        o.target_reference='installment:'||p_id::text
        or (o.target_reference='payoff:'||v_sale_id::text)
        or (o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b
          where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[]))
      )) then
      delete from public.sale_payment_creations where reservation_id=v_claim;
      return jsonb_build_object('busy',true);
    end if;
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (
      select i.provider_charge_id as charge_id from public.installments i
      where i.id=p_id and i.provider_charge_id like 'asaas:%'
      union
      select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o
      where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null
        and o.target_reference='installment:'||p_id::text
      union
      select b.charge_id from public.installment_bundles b
      where b.sale_id=v_sale_id and b.status='open'
        and b.installment_ids @> array[p_id]::uuid[] and b.charge_id like 'asaas:%'
      union
      select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o
      where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null
        and o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b
          where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[]
            and b.charge_id='asaas:'||o.environment||':'||o.remote_id)
      union
      select p.charge_id from public.sale_payoffs p
      where p.sale_id=v_sale_id and p.status='open' and p.charge_id like 'asaas:%'
      union
      select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o
      where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null
        and o.target_reference='payoff:'||v_sale_id::text
    ) charges;
    v_authorizations:='[]'::jsonb;
  else
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (
      select v_sale.entry_charge_id as charge_id where v_sale.entry_charge_id like 'asaas:%'
    ) charges;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'remote_id',remote_id) order by id),'[]'::jsonb) into v_authorizations
    from public.pix_automatic_authorizations where sale_id=v_sale_id and status in ('created','active');
  end if;
  return jsonb_build_object('reservation_id',v_claim,'charge_ids',v_charges,'authorizations',v_authorizations);
end;
$$;
revoke all on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) from public,anon,authenticated;
grant execute on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) to service_role;

create function public.invalidate_manual_payment_pix(p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_installment_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select sale_id,installment_id into v_sale_id,v_installment_id from public.sale_payment_creations
  where reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now() for update;
  if not found then raise exception 'write-off reservation expired' using errcode='22023'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if v_installment_id is not null then
    update public.asaas_operations o set state='closed',updated_at=now()
      where o.kind='charge' and o.state in ('creating','created','uncertain') and o.remote_id is not null and (
        o.target_reference='installment:'||v_installment_id::text
        or (o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b
          where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[v_installment_id]::uuid[]
            and b.charge_id='asaas:'||o.environment||':'||o.remote_id))
        or (o.target_reference='payoff:'||v_sale_id::text and exists(select 1 from public.sale_payoffs p
          where p.sale_id=v_sale_id and p.status='open' and p.charge_id='asaas:'||o.environment||':'||o.remote_id))
      );
    update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null
      where id=v_installment_id and sale_id=v_sale_id and status not in ('paid','cancelled');
    update public.installment_bundles set status='replaced',charge_expires_at=now()
      where sale_id=v_sale_id and status='open' and installment_ids @> array[v_installment_id]::uuid[];
    update public.sale_payoffs set status='replaced',charge_expires_at=now()
      where sale_id=v_sale_id and status='open';
  else
    update public.sales set entry_pix_copy_paste=null,entry_charge_expires_at=now()
      where id=v_sale_id and entry_status='pending';
  end if;
end;
$$;
revoke all on function public.invalidate_manual_payment_pix(uuid) from public,anon,authenticated;
grant execute on function public.invalidate_manual_payment_pix(uuid) to service_role;

drop function public.mark_installment_paid(uuid,date,text,bigint);
create function public.mark_installment_paid(p_installment_id uuid,p_paid_on date,p_note text,p_received_cents bigint,p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_installment public.installments; v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  select * into v_installment from public.installments where id=p_installment_id and sale_id=v_sale_id for update;
  if not found or v_installment.status in ('paid','cancelled') then raise exception 'installment already paid or cancelled' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and installment_id=p_installment_id
    and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  v_received:=coalesce(p_received_cents,v_installment.amount_cents+private.late_charges_cents(v_installment.amount_cents,v_installment.due_on,p_paid_on));
  if v_received<v_installment.amount_cents or v_received>v_installment.amount_cents*3 then raise exception 'received amount out of range' using errcode='22023'; end if;
  perform private.settle_installment(v_installment.id,(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo','installment.paid_manual',(select auth.uid()),
    jsonb_build_object('method','manual','paid_on',p_paid_on,'note',nullif(trim(p_note),''),'received_cents',v_received));
  update public.installments set paid_amount_cents=v_received,late_charges_cents=v_received-v_installment.amount_cents where id=v_installment.id;
  update public.installment_bundles set status='replaced',charge_expires_at=now()
    where sale_id=v_sale_id and status='open' and installment_ids @> array[p_installment_id]::uuid[];
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
revoke all on function public.mark_installment_paid(uuid,date,text,bigint,uuid) from public,anon;
grant execute on function public.mark_installment_paid(uuid,date,text,bigint,uuid) to authenticated;

drop function public.mark_entry_paid(uuid,date,text);
create function public.mark_entry_paid(p_sale_id uuid,p_paid_on date,p_note text,p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.entry_status<>'pending' then raise exception 'entry is not pending' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and installment_id is null
    and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  perform private.settle_entry(v_sale.id,(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo','entry.paid_manual',(select auth.uid()),
    jsonb_build_object('method','manual','paid_on',p_paid_on,'note',nullif(trim(p_note),'')));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
revoke all on function public.mark_entry_paid(uuid,date,text,uuid) from public,anon;
grant execute on function public.mark_entry_paid(uuid,date,text,uuid) to authenticated;
