create or replace function private.installment_cancellation_charge_ids(p_item public.installments)
returns text[] language plpgsql security definer set search_path='' as $$
declare v_charge_ids text[];
begin
  if p_item.agreement_id is not null
    or private.customer_payment_proof_pending(p_item.sale_id)
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_item.sale_id and p.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=p_item.sale_id and b.status='open' and p_item.id=any(b.installment_ids)) then
    raise exception 'installment has a shared payment' using errcode='22023';
  end if;
  if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.target_reference='installment:'||p_item.id::text
    and o.state in ('creating','created','uncertain') and (o.remote_id is null or o.store_id<>p_item.store_id))
    or (p_item.provider_charge_id is null and (p_item.boleto_url is not null or p_item.pix_copy_paste is not null)) then
    raise exception 'installment charge reconciliation required' using errcode='22023';
  end if;
  select coalesce(array_agg(ids.charge_id order by ids.charge_id),'{}'::text[]) into v_charge_ids
  from (
    select p_item.provider_charge_id as charge_id where p_item.provider_charge_id is not null
    union
    select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o
      where o.kind='charge' and o.store_id=p_item.store_id and o.target_reference='installment:'||p_item.id::text
        and o.remote_id is not null and (o.state in ('creating','created','uncertain')
          or split_part(o.operation_key,':',1)='pix-automatico-'||p_item.id::text)
  ) ids;
  if exists(select 1 from unnest(v_charge_ids) id where id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$') then
    raise exception 'untracked installment charge' using errcode='22023';
  end if;
  return v_charge_ids;
end;
$$;

alter function public.reserve_installment_cancellation(uuid) rename to reserve_installment_cancellation_base;
alter function public.reserve_installment_cancellation_base(uuid) set schema private;
create function public.reserve_installment_cancellation(p_installment_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_reservation jsonb; v_item public.installments; v_authorization jsonb; v_automatic_ids text[];
begin
  v_reservation:=private.reserve_installment_cancellation_base(p_installment_id);
  select * into strict v_item from public.installments where id=p_installment_id;
  select jsonb_build_object('environment',a.environment,'id',a.remote_id,'customer',a.customer_id,'due_on',v_item.due_on) into v_authorization
  from public.pix_automatic_authorizations a where a.sale_id=v_item.sale_id and a.store_id=v_item.store_id and a.status in ('created','active');
  -- Keep the known debit ID even if PAYMENT_DELETED already closed the local operation.
  select coalesce(array_agg(distinct 'asaas:'||o.environment||':'||o.remote_id),'{}'::text[]) into v_automatic_ids
  from public.asaas_operations o where o.kind='charge' and o.store_id=v_item.store_id and o.remote_id is not null
    and o.target_reference='installment:'||p_installment_id::text and split_part(o.operation_key,':',1)='pix-automatico-'||p_installment_id::text;
  return v_reservation||jsonb_build_object('authorization',v_authorization,'automatic_charge_ids',v_automatic_ids);
end;
$$;

alter function public.cancel_installment(uuid,text,uuid) rename to cancel_installment_base;
alter function public.cancel_installment_base(uuid,text,uuid) set schema private;
create function public.cancel_installment(p_installment_id uuid,p_reason text,p_reservation_id uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare v_sale uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_reservation_id is null then
    select s.id into v_sale from public.sales s join public.installments i on i.sale_id=s.id
    where i.id=p_installment_id for update of s;
    if exists(select 1 from public.pix_automatic_authorizations a where a.sale_id=v_sale and a.status in ('created','active')) then
      raise exception 'verified installment cancellation required' using errcode='22023';
    end if;
  end if;
  perform private.cancel_installment_base(p_installment_id,p_reason,p_reservation_id);
end;
$$;

-- A worker that selected a future installment before cancellation must recheck it after acquiring the sale lock.
create or replace function private.guard_active_sale_asaas_operation()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_kind text; v_target uuid; v_sale_id uuid; v_status text; v_cancellation_pending_at timestamptz;
begin
  if new.kind<>'charge' or new.state not in ('creating','created','uncertain') then return new; end if;
  if new.target_reference !~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return new; end if;
  v_kind:=split_part(new.target_reference,':',1);
  v_target:=split_part(new.target_reference,':',2)::uuid;
  if v_kind='installment' then
    select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id where i.id=v_target for update of s;
    if new.state='creating' and exists(select 1 from public.installments i where i.id=v_target and i.status='cancelled') then
      raise exception 'installment is cancelled' using errcode='22023';
    end if;
  elsif v_kind='agreement_installment' then
    select s.id into v_sale_id from public.agreement_installments ai
    join public.agreements a on a.id=ai.agreement_id join public.sales s on s.id=a.sale_id
    where ai.id=v_target for update of s;
  else
    v_sale_id:=v_target;
    perform 1 from public.sales where id=v_sale_id for update;
  end if;
  if v_sale_id is null then raise exception 'asaas charge sale target not found' using errcode='22023'; end if;
  select status,cancellation_pending_at into v_status,v_cancellation_pending_at from public.sales where id=v_sale_id;
  if v_status is distinct from 'active' or v_cancellation_pending_at>now()-interval '10 minutes' then
    raise exception 'sale is not accepting new charges' using errcode='22023';
  end if;
  return new;
end;
$$;

revoke all on function private.reserve_installment_cancellation_base(uuid),private.cancel_installment_base(uuid,text,uuid)
  from public,anon,authenticated,service_role;
revoke all on function public.reserve_installment_cancellation(uuid),public.cancel_installment(uuid,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.reserve_installment_cancellation(uuid),public.cancel_installment(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';
