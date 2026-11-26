alter table public.sale_payment_creations
  add column writeoff_authorized_by uuid,
  add column writeoff_paid_on date,
  add column writeoff_received_cents bigint,
  add column writeoff_ready boolean not null default false;

-- An older application must stop before cancellation when it cannot authorize the reservation.
alter function public.reserve_manual_payment_writeoff(text,uuid,date,bigint)
  rename to reserve_manual_writeoff_for_confirmation;

create function public.authorize_manual_payment_writeoff(p_reservation_id uuid,p_paid_on date,p_received_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  update public.sale_payment_creations
  set writeoff_authorized_by=(select auth.uid()),writeoff_paid_on=p_paid_on,writeoff_received_cents=p_received_cents
  where reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()
    and writeoff_authorized_by is null and not writeoff_ready and p_paid_on is not null;
  if not found then raise exception 'write-off reservation unavailable' using errcode='22023'; end if;
end;
$$;
revoke all on function public.authorize_manual_payment_writeoff(uuid,date,bigint) from public,anon;
grant execute on function public.authorize_manual_payment_writeoff(uuid,date,bigint) to authenticated;

create function private.manual_writeoff_authorized(p_reservation_id uuid,p_kind text,p_id uuid,p_paid_on date,p_received_cents bigint)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.sale_payment_creations c
    where c.reservation_id=p_reservation_id and c.kind='manual_writeoff' and c.expires_at>now()
      and c.writeoff_authorized_by=(select auth.uid()) and c.writeoff_ready
      and c.writeoff_paid_on=p_paid_on and c.writeoff_received_cents is not distinct from p_received_cents
      and case p_kind
        when 'installment' then c.installment_id=p_id
        when 'agreement_installment' then c.agreement_installment_id=p_id
        when 'entry' then c.sale_id=p_id and c.installment_id is null and c.agreement_installment_id is null
        else false
      end);
$$;
revoke all on function private.manual_writeoff_authorized(uuid,text,uuid,date,bigint) from public,anon,authenticated,service_role;
grant execute on function private.manual_writeoff_authorized(uuid,text,uuid,date,bigint) to postgres;

create or replace function public.invalidate_manual_payment_pix(p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_installment_id uuid; v_agreement_installment_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select sale_id,installment_id,agreement_installment_id into v_sale_id,v_installment_id,v_agreement_installment_id
    from public.sale_payment_creations where reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now() for update;
  if not found then raise exception 'write-off reservation expired' using errcode='22023'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if v_installment_id is not null then
    update public.asaas_operations o set state='closed',updated_at=now() where o.kind='charge' and o.state in ('creating','created','uncertain') and o.remote_id is not null and (
      o.target_reference='installment:'||v_installment_id::text
      or (o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[v_installment_id]::uuid[] and b.charge_id='asaas:'||o.environment||':'||o.remote_id))
      or (o.target_reference='payoff:'||v_sale_id::text and exists(select 1 from public.sale_payoffs p where p.sale_id=v_sale_id and p.status='open' and p.charge_id='asaas:'||o.environment||':'||o.remote_id)));
    update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
      where id=v_installment_id and sale_id=v_sale_id and status not in ('paid','cancelled');
    update public.installment_bundles set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open' and installment_ids @> array[v_installment_id]::uuid[];
    update public.sale_payoffs set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open';
  elsif v_agreement_installment_id is not null then
    update public.asaas_operations set state='closed',updated_at=now() where kind='charge' and state in ('creating','created','uncertain') and remote_id is not null and target_reference='agreement_installment:'||v_agreement_installment_id::text;
    update public.agreement_installments set pix_charge_id=null,pix_copy_paste=null,pix_expires_at=now(),boleto_url=null,digitable_line=null
      where id=v_agreement_installment_id and status='open';
  else
    update public.sales set entry_pix_copy_paste=null,entry_charge_expires_at=now() where id=v_sale_id and entry_status='pending';
  end if;
  update public.sale_payment_creations set writeoff_ready=true
  where reservation_id=p_reservation_id and writeoff_authorized_by is not null;
end; $$;

create or replace function public.mark_installment_paid(p_installment_id uuid,p_paid_on date,p_note text,p_received_cents bigint,p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_installment public.installments; v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint; v_max bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'installment',p_installment_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  select * into v_installment from public.installments where id=p_installment_id and sale_id=v_sale_id for update;
  if not found or v_installment.status in ('paid','cancelled') then raise exception 'installment already paid or cancelled' using errcode='22023'; end if;
  if not exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and installment_id=p_installment_id and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  v_max:=v_installment.amount_cents+private.late_charges_cents(v_installment.amount_cents,v_installment.due_on,p_paid_on);
  v_received:=coalesce(p_received_cents,v_max);
  if v_received<v_installment.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  perform private.settle_installment(v_installment.id,(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo','installment.paid_manual',(select auth.uid()),jsonb_build_object('method','manual','paid_on',p_paid_on,'note',nullif(trim(p_note),''),'received_cents',v_received));
  update public.installments set paid_amount_cents=v_received,late_charges_cents=v_received-v_installment.amount_cents where id=v_installment.id;
  update public.installment_bundles set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open' and installment_ids @> array[p_installment_id]::uuid[];
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end; $$;

create or replace function public.mark_agreement_installment_paid(p_id uuid,p_paid_on date,p_note text default null,p_received_cents bigint default null,p_reservation_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_item public.agreement_installments; v_agreement public.agreements; v_sale public.sales; v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_max bigint; v_received bigint; v_before bigint; v_share bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'agreement_installment',p_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then raise exception 'invalid payment date or note' using errcode='22023'; end if;
  select a.sale_id into v_sale_id from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id where ai.id=p_id;
  if not found then raise exception 'agreement installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and agreement_installment_id=p_id and reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now()) then raise exception 'write-off reservation required' using errcode='22023'; end if;
  select * into v_item from public.agreement_installments where id=p_id for update;
  if not found or v_item.status<>'open' then raise exception 'agreement installment not open' using errcode='22023'; end if;
  select * into v_agreement from public.agreements where id=v_item.agreement_id for update;
  if not found or v_agreement.status<>'active' or v_agreement.sale_id<>v_sale_id then raise exception 'agreement not active' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=v_sale_id;
  v_max:=v_item.amount_cents+private.late_charges_cents(v_item.amount_cents,v_item.due_on,p_paid_on);
  v_received:=coalesce(p_received_cents,v_max);
  if v_received<v_item.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  update public.agreement_installments set status='paid',paid_at=(p_paid_on+time '12:00') at time zone 'America/Sao_Paulo',paid_amount_cents=v_received,late_charges_cents=v_received-v_item.amount_cents where id=v_item.id;
  select coalesce(sum(amount_cents),0) into v_before from public.agreement_installments where agreement_id=v_agreement.id and number<v_item.number;
  v_share:=floor(v_agreement.store_share_cents::numeric*(v_before+v_item.amount_cents)/v_agreement.total_cents)::bigint-floor(v_agreement.store_share_cents::numeric*v_before/v_agreement.total_cents)::bigint;
  if v_share>0 then
    insert into public.store_payouts(store_id,sale_id,agreement_installment_id,source,amount_cents,gross_cents,commission_cents)
    values(v_agreement.store_id,v_agreement.sale_id,v_item.id,'agreement',v_share,v_item.amount_cents,0) on conflict do nothing;
  end if;
  if not exists(select 1 from public.agreement_installments where agreement_id=v_agreement.id and status='open') then update public.agreements set status='completed' where id=v_agreement.id; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_agreement.store_id,v_sale.application_id,(select auth.uid()),'agreement.installment_paid',jsonb_build_object('agreement_id',v_agreement.id,'installment_number',v_item.number,'received_cents',v_received,'payout_cents',v_share,'paid_on',p_paid_on,'note',nullif(trim(p_note),'')));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end; $$;

create or replace function public.mark_entry_paid(p_sale_id uuid,p_paid_on date,p_note text,p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation_id,'entry',p_sale_id,p_paid_on,null) then
    raise exception 'write-off authorization required' using errcode='28000'; end if;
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

notify pgrst,'reload schema';
