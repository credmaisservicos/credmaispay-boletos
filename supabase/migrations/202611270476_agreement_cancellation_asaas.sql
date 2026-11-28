-- Cancel an agreement only after its own charges have been confirmed closed at Asaas.
create function private.lock_agreement_cancellation(p_agreement_id uuid)
returns void language plpgsql set search_path='' as $$
declare v_sale_id uuid;
begin
  select s.id into v_sale_id from public.sales s join public.agreements a on a.sale_id=s.id
  where a.id=p_agreement_id and s.status='active' and a.status='active'
    and (s.cancellation_pending_at is null or s.cancellation_pending_at<=now()-interval '10 minutes')
  for update of s;
  if not found or exists(select 1 from public.agreement_installments where agreement_id=p_agreement_id and status='paid')
    or private.customer_payment_proof_pending(v_sale_id)
    or exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and expires_at>now()) then
    raise exception 'agreement unavailable for cancellation' using errcode='22023';
  end if;
end;
$$;

create function private.agreement_cancellation_charge_ids(p_agreement_id uuid)
returns text[] language plpgsql set search_path='' as $$
declare v_charge_ids text[];
begin
  if exists(
    select 1 from public.agreement_installments ai
    where ai.agreement_id=p_agreement_id and (
      (ai.pix_charge_id is null and (ai.boleto_url is not null or ai.digitable_line is not null or ai.pix_copy_paste is not null))
      or (ai.pix_charge_id is not null and not exists(
        select 1 from public.asaas_operations o
        where o.kind='charge' and o.store_id=ai.store_id and o.target_reference='agreement_installment:'||ai.id::text
          and o.state in ('creating','created','uncertain','closed') and ai.pix_charge_id='asaas:'||o.environment||':'||o.remote_id
      ))
      or exists(
        select 1 from public.asaas_operations o
        where o.kind='charge' and o.store_id=ai.store_id and o.target_reference='agreement_installment:'||ai.id::text
          and o.state in ('creating','created','uncertain') and o.remote_id is null
      )
    )
  ) then
    raise exception 'agreement charge reconciliation required' using errcode='22023';
  end if;

  select coalesce(array_agg(ids.charge_id order by ids.charge_id),'{}'::text[]) into v_charge_ids
  from (
    select ai.pix_charge_id as charge_id from public.agreement_installments ai
    where ai.agreement_id=p_agreement_id and ai.pix_charge_id is not null
    union
    select 'asaas:'||o.environment||':'||o.remote_id
    from public.agreement_installments ai join public.asaas_operations o
      on o.target_reference='agreement_installment:'||ai.id::text and o.store_id=ai.store_id
    where ai.agreement_id=p_agreement_id and o.kind='charge' and o.state in ('creating','created','uncertain')
  ) ids;
  return v_charge_ids;
end;
$$;

create function public.agreement_cancellation_charge_ids(p_agreement_id uuid)
returns text[] language plpgsql security definer set search_path='' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  perform private.lock_agreement_cancellation(p_agreement_id);
  return private.agreement_cancellation_charge_ids(p_agreement_id);
end;
$$;

create function public.reconcile_cancelled_agreement_charge(p_agreement_id uuid,p_charge_id text)
returns void language plpgsql security definer set search_path='' as $$
declare v_installment_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_charge_id is null or p_charge_id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid Asaas charge' using errcode='22023';
  end if;
  perform private.lock_agreement_cancellation(p_agreement_id);
  select ai.id into v_installment_id from public.agreement_installments ai
  join public.asaas_operations o on o.target_reference='agreement_installment:'||ai.id::text and o.store_id=ai.store_id
  where ai.agreement_id=p_agreement_id and ai.status='open' and o.kind='charge'
    and o.environment=split_part(p_charge_id,':',2) and o.remote_id=split_part(p_charge_id,':',3)
    and o.state in ('creating','created','uncertain','closed')
  for update of ai;
  if not found then raise exception 'charge does not belong to an open agreement installment' using errcode='22023'; end if;

  update public.asaas_operations set state='closed',updated_at=now()
  where kind='charge' and environment=split_part(p_charge_id,':',2) and remote_id=split_part(p_charge_id,':',3)
    and target_reference='agreement_installment:'||v_installment_id::text and state in ('creating','created','uncertain');
  update public.agreement_installments set pix_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
  where id=v_installment_id and pix_charge_id=p_charge_id;
end;
$$;

alter function public.cancel_agreement(uuid,text) rename to cancel_agreement_core;
alter function public.cancel_agreement_core(uuid,text) set schema private;

create function public.cancel_agreement(p_agreement_id uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  perform private.lock_agreement_cancellation(p_agreement_id);
  if cardinality(private.agreement_cancellation_charge_ids(p_agreement_id))>0 then
    raise exception 'agreement charges must be closed first' using errcode='22023';
  end if;
  perform private.cancel_agreement_core(p_agreement_id,p_reason);
end;
$$;

revoke all on function private.lock_agreement_cancellation(uuid),private.agreement_cancellation_charge_ids(uuid),
  private.cancel_agreement_core(uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.agreement_cancellation_charge_ids(uuid),public.cancel_agreement(uuid,text),
  public.reconcile_cancelled_agreement_charge(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.agreement_cancellation_charge_ids(uuid),public.cancel_agreement(uuid,text) to authenticated;
grant execute on function public.reconcile_cancelled_agreement_charge(uuid,text) to service_role;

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
    if new.state='creating' and not exists(
      select 1 from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id
      where ai.id=v_target and ai.status='open' and a.status='active'
    ) then
      raise exception 'agreement installment is unavailable' using errcode='22023';
    end if;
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
