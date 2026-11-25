-- Write-offs are single-sale reservations and can only settle for the amount due on the recorded date.
alter table public.sale_payment_creations
  add column agreement_installment_id uuid references public.agreement_installments(id) on delete cascade;
alter table public.sale_payment_creations drop constraint if exists sale_payment_creations_kind_check;
alter table public.sale_payment_creations add constraint sale_payment_creations_kind_check
  check (kind in ('installment', 'payoff', 'boleto', 'bundle', 'entry', 'manual_writeoff', 'payment_proof'));
alter table public.sale_payment_creations drop constraint if exists sale_payment_creations_check;
alter table public.sale_payment_creations add constraint sale_payment_creations_check check (
  (kind in ('installment', 'boleto') and installment_id is not null and agreement_installment_id is null and bundle_numbers is null)
  or (kind = 'manual_writeoff' and bundle_numbers is null and num_nonnulls(installment_id, agreement_installment_id) <= 1)
  or (kind in ('payment_proof', 'payoff', 'entry') and installment_id is null and agreement_installment_id is null and bundle_numbers is null)
  or (kind = 'bundle' and installment_id is null and agreement_installment_id is null and bundle_numbers is not null and cardinality(bundle_numbers) between 2 and 48)
);

create or replace function public.reserve_manual_payment_writeoff(p_kind text,p_id uuid,p_paid_on date,p_received_cents bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale_id uuid; v_sale public.sales; v_installment public.installments; v_agreement_item public.agreement_installments;
  v_agreement public.agreements; v_claim uuid; v_charges jsonb; v_authorizations jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint; v_max bigint;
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
    v_max:=v_installment.amount_cents+private.late_charges_cents(v_installment.amount_cents,v_installment.due_on,p_paid_on);
    v_received:=coalesce(p_received_cents,v_max);
    if v_received<v_installment.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  elsif p_kind='agreement_installment' then
    select a.sale_id into v_sale_id from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id where ai.id=p_id;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_sale from public.sales where id=v_sale_id for update;
    if not found then return jsonb_build_object('unavailable',true); end if;
    select * into v_agreement_item from public.agreement_installments where id=p_id for update;
    if not found or v_agreement_item.status<>'open' then return jsonb_build_object('unavailable',true); end if;
    select * into v_agreement from public.agreements where id=v_agreement_item.agreement_id for update;
    if not found or v_agreement.status<>'active' or v_agreement.sale_id<>v_sale.id then return jsonb_build_object('unavailable',true); end if;
    -- A manually registered boleto has no provider ID to cancel or reconcile, so leave it untouched.
    if v_agreement_item.boleto_url is not null and coalesce(v_agreement_item.pix_charge_id,'') not like 'asaas:%' then
      raise exception 'manual boleto without a tracked Asaas charge' using errcode='22023';
    end if;
    v_max:=v_agreement_item.amount_cents+private.late_charges_cents(v_agreement_item.amount_cents,v_agreement_item.due_on,p_paid_on);
    v_received:=coalesce(p_received_cents,v_max);
    if v_received<v_agreement_item.amount_cents or v_received>v_max then raise exception 'received amount out of range' using errcode='22023'; end if;
  elsif p_kind='entry' then
    if p_received_cents is not null then raise exception 'entry received amount is not supported' using errcode='22023'; end if;
    select * into v_sale from public.sales where id=p_id for update;
    if not found or v_sale.entry_status<>'pending' then return jsonb_build_object('unavailable',true); end if;
    v_sale_id:=v_sale.id;
  else raise exception 'invalid payment kind' using errcode='22023'; end if;

  delete from public.sale_payment_creations where sale_id=v_sale_id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id) then return jsonb_build_object('busy',true); end if;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,agreement_installment_id,expires_at)
  values(v_sale_id,'manual_writeoff',case when p_kind='installment' then p_id end,case when p_kind='agreement_installment' then p_id end,now()+interval '10 minutes')
  returning reservation_id into v_claim;

  if p_kind='installment' then
    if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.state in ('creating','uncertain') and o.remote_id is null and (
      o.target_reference='installment:'||p_id::text or o.target_reference='payoff:'||v_sale_id::text
      or (o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[])))) then
      delete from public.sale_payment_creations where reservation_id=v_claim; return jsonb_build_object('busy',true);
    end if;
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (
      select i.provider_charge_id as charge_id from public.installments i where i.id=p_id and i.provider_charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='installment:'||p_id::text
      union select b.charge_id from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[] and b.charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[p_id]::uuid[] and b.charge_id='asaas:'||o.environment||':'||o.remote_id)
      union select p.charge_id from public.sale_payoffs p where p.sale_id=v_sale_id and p.status='open' and p.charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='payoff:'||v_sale_id::text
    ) charges;
    v_authorizations:='[]'::jsonb;
  elsif p_kind='agreement_installment' then
    if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.state in ('creating','uncertain') and o.remote_id is null and o.target_reference='agreement_installment:'||p_id::text) then
      delete from public.sale_payment_creations where reservation_id=v_claim; return jsonb_build_object('busy',true);
    end if;
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (
      select ai.pix_charge_id as charge_id from public.agreement_installments ai where ai.id=p_id and ai.pix_charge_id like 'asaas:%'
      union select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o where o.kind='charge' and o.state in ('created','uncertain') and o.remote_id is not null and o.target_reference='agreement_installment:'||p_id::text
    ) charges;
    v_authorizations:='[]'::jsonb;
  else
    select coalesce(jsonb_agg(distinct charge_id),'[]'::jsonb) into v_charges from (select v_sale.entry_charge_id as charge_id where v_sale.entry_charge_id like 'asaas:%') charges;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'remote_id',remote_id) order by id),'[]'::jsonb) into v_authorizations
      from public.pix_automatic_authorizations where sale_id=v_sale_id and status in ('created','active');
  end if;
  return jsonb_build_object('reservation_id',v_claim,'charge_ids',v_charges,'authorizations',v_authorizations);
end; $$;
revoke all on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) from public,anon,authenticated;
grant execute on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) to service_role;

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
    update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null where id=v_installment_id and sale_id=v_sale_id and status not in ('paid','cancelled');
    update public.installment_bundles set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open' and installment_ids @> array[v_installment_id]::uuid[];
    update public.sale_payoffs set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open';
  elsif v_agreement_installment_id is not null then
    update public.asaas_operations set state='closed',updated_at=now() where kind='charge' and state in ('creating','created','uncertain') and remote_id is not null and target_reference='agreement_installment:'||v_agreement_installment_id::text;
    update public.agreement_installments set pix_charge_id=null,pix_copy_paste=null,pix_expires_at=now(),boleto_url=null,digitable_line=null
      where id=v_agreement_installment_id and status='open';
  else
    update public.sales set entry_pix_copy_paste=null,entry_charge_expires_at=now() where id=v_sale_id and entry_status='pending';
  end if;
end; $$;
revoke all on function public.invalidate_manual_payment_pix(uuid) from public,anon,authenticated;
grant execute on function public.invalidate_manual_payment_pix(uuid) to service_role;

drop function public.mark_installment_paid(uuid,date,text,bigint,uuid);
create function public.mark_installment_paid(p_installment_id uuid,p_paid_on date,p_note text,p_received_cents bigint,p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_installment public.installments; v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_received bigint; v_max bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator finance access required' using errcode='42501'; end if;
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
revoke all on function public.mark_installment_paid(uuid,date,text,bigint,uuid) from public,anon;
grant execute on function public.mark_installment_paid(uuid,date,text,bigint,uuid) to authenticated;

drop function public.mark_agreement_installment_paid(uuid,date,text,bigint);
create function public.mark_agreement_installment_paid(p_id uuid,p_paid_on date,p_note text default null,p_received_cents bigint default null,p_reservation_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_item public.agreement_installments; v_agreement public.agreements; v_sale public.sales; v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_max bigint; v_received bigint; v_before bigint; v_share bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode='42501'; end if;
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
revoke all on function public.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) from public,anon;
grant execute on function public.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) to authenticated;

notify pgrst, 'reload schema';
