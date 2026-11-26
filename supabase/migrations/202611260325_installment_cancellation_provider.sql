alter table public.sale_payment_creations drop constraint sale_payment_creations_kind_check,
  drop constraint sale_payment_creations_check;
alter table public.sale_payment_creations
  add constraint sale_payment_creations_kind_check check (
    kind in ('installment','payoff','boleto','bundle','entry','manual_writeoff','payment_proof','agreement','installment_cancel')
  ),
  add constraint sale_payment_creations_check check (
    (kind in ('installment','boleto','installment_cancel') and installment_id is not null and agreement_installment_id is null and bundle_numbers is null)
    or (kind='manual_writeoff' and bundle_numbers is null and num_nonnulls(installment_id,agreement_installment_id)<=1)
    or (kind in ('payment_proof','payoff','entry') and installment_id is null and agreement_installment_id is null and bundle_numbers is null)
    or (kind in ('bundle','agreement') and installment_id is null and agreement_installment_id is null and bundle_numbers is not null
      and cardinality(bundle_numbers) between (case when kind='agreement' then 1 else 2 end) and 48)
  ),
  add column installment_cancel_actor_id uuid references auth.users(id),
  add column installment_cancel_charge_ids text[],
  add column installment_cancel_verified boolean not null default false;

create function private.installment_cancellation_charge_ids(p_item public.installments)
returns text[] language plpgsql security definer set search_path='' as $$
declare v_charge_ids text[];
begin
  if p_item.agreement_id is not null
    or private.customer_payment_proof_pending(p_item.sale_id)
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_item.sale_id and p.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=p_item.sale_id and b.status='open' and p_item.id=any(b.installment_ids))
    or exists(select 1 from public.pix_automatic_authorizations a where a.sale_id=p_item.sale_id and a.status in ('created','active')) then
    raise exception 'installment has a shared or automatic payment' using errcode='22023';
  end if;
  if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.target_reference='installment:'||p_item.id::text
    and o.state in ('creating','created','uncertain') and o.remote_id is null)
    or (p_item.provider_charge_id is null and (p_item.boleto_url is not null or p_item.pix_copy_paste is not null)) then
    raise exception 'installment charge reconciliation required' using errcode='22023';
  end if;
  select coalesce(array_agg(ids.charge_id order by ids.charge_id),'{}'::text[]) into v_charge_ids
  from (
    select p_item.provider_charge_id as charge_id where p_item.provider_charge_id is not null
    union
    select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o
      where o.kind='charge' and o.target_reference='installment:'||p_item.id::text and o.state in ('creating','created','uncertain')
  ) ids;
  if exists(select 1 from unnest(v_charge_ids) id where id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$') then
    raise exception 'untracked installment charge' using errcode='22023';
  end if;
  return v_charge_ids;
end;
$$;
revoke all on function private.installment_cancellation_charge_ids(public.installments) from public,anon,authenticated,service_role;

create function public.reserve_installment_cancellation(p_installment_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_sale public.sales; v_item public.installments; v_ids text[]; v_reservation uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  select s.* into v_sale from public.sales s join public.installments i on i.sale_id=s.id where i.id=p_installment_id for update of s;
  if not found or v_sale.status<>'active' or v_sale.cancellation_pending_at>now()-interval '10 minutes' then
    raise exception 'sale unavailable' using errcode='22023';
  end if;
  select * into v_item from public.installments where id=p_installment_id for update;
  if not found or v_item.status in ('paid','cancelled') then raise exception 'installment unavailable' using errcode='22023'; end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale.id) then
    raise exception 'payment operation in progress' using errcode='55P03';
  end if;
  v_ids:=private.installment_cancellation_charge_ids(v_item);
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at,installment_cancel_actor_id,installment_cancel_charge_ids)
  values(v_sale.id,'installment_cancel',p_installment_id,now()+interval '10 minutes',(select auth.uid()),v_ids)
  returning reservation_id into v_reservation;
  update public.sales set cancellation_pending_at=now() where id=v_sale.id;
  return jsonb_build_object('reservation_id',v_reservation,'charge_ids',v_ids);
end;
$$;
revoke all on function public.reserve_installment_cancellation(uuid) from public,anon,service_role;
grant execute on function public.reserve_installment_cancellation(uuid) to authenticated;

create function public.verify_installment_cancellation(p_reservation_id uuid,p_charge_ids text[])
returns void language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  update public.sale_payment_creations set installment_cancel_verified=true
  where reservation_id=p_reservation_id and kind='installment_cancel' and expires_at>now()
    and installment_cancel_charge_ids=p_charge_ids;
  if not found then raise exception 'installment cancellation reservation changed' using errcode='22023'; end if;
end;
$$;
revoke all on function public.verify_installment_cancellation(uuid,text[]) from public,anon,authenticated;
grant execute on function public.verify_installment_cancellation(uuid,text[]) to service_role;

drop function public.cancel_installment(uuid,text);
create function public.cancel_installment(p_installment_id uuid,p_reason text,p_reservation_id uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare v_sale public.sales; v_item public.installments; v_reservation public.sale_payment_creations; v_ids text[];
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if length(trim(coalesce(p_reason,'')))<3 or length(p_reason)>300 then raise exception 'reason required' using errcode='22023'; end if;
  select s.* into v_sale from public.sales s join public.installments i on i.sale_id=s.id where i.id=p_installment_id for update of s;
  if not found or v_sale.status<>'active' then raise exception 'sale unavailable' using errcode='22023'; end if;
  select * into v_item from public.installments where id=p_installment_id for update;
  if not found or v_item.status in ('paid','cancelled') then raise exception 'installment unavailable' using errcode='22023'; end if;
  v_ids:=private.installment_cancellation_charge_ids(v_item);
  select * into v_reservation from public.sale_payment_creations where sale_id=v_sale.id and expires_at>now() for update;
  if p_reservation_id is null then
    if cardinality(v_ids)>0 or v_reservation.reservation_id is not null or v_sale.cancellation_pending_at>now()-interval '10 minutes' then
      raise exception 'verified installment cancellation required' using errcode='22023';
    end if;
  elsif v_reservation.reservation_id is distinct from p_reservation_id
    or v_reservation.kind<>'installment_cancel' or v_reservation.installment_id<>p_installment_id
    or v_reservation.installment_cancel_actor_id is distinct from (select auth.uid())
    or not v_reservation.installment_cancel_verified or v_reservation.installment_cancel_charge_ids<>v_ids then
    raise exception 'verified installment cancellation required' using errcode='22023';
  end if;

  update public.asaas_operations o set state='closed',updated_at=now()
    where o.kind='charge' and o.target_reference='installment:'||p_installment_id::text and o.state in ('creating','created','uncertain')
      and ('asaas:'||o.environment||':'||o.remote_id)=any(v_ids);
  update public.notification_jobs set status='cancelled',updated_at=now() where installment_id=p_installment_id and status='scheduled';
  update public.installments set status='cancelled',provider_charge_id=null,boleto_url=null,digitable_line=null,
    pix_copy_paste=null,pix_expires_at=null where id=p_installment_id;
  if p_reservation_id is not null then
    delete from public.sale_payment_creations where reservation_id=p_reservation_id;
    update public.sales set cancellation_pending_at=null where id=v_sale.id;
  end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_item.store_id,v_sale.application_id,(select auth.uid()),'installment.cancelled',
    jsonb_build_object('reason',trim(p_reason),'installment_id',p_installment_id,'installment_number',v_item.installment_number,
      'verified_charge_count',cardinality(v_ids)));
end;
$$;
revoke all on function public.cancel_installment(uuid,text,uuid) from public,anon,service_role;
grant execute on function public.cancel_installment(uuid,text,uuid) to authenticated;
