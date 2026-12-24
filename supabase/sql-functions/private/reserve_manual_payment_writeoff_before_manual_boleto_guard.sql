CREATE OR REPLACE FUNCTION private.reserve_manual_payment_writeoff_before_manual_boleto_guard(p_kind text, p_id uuid, p_paid_on date, p_received_cents bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    v_max:=v_installment.amount_cents+private.late_charges_cents(v_sale_id, v_installment.amount_cents,v_installment.due_on,p_paid_on);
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
    v_max:=v_agreement_item.amount_cents+private.late_charges_cents(v_sale_id, v_agreement_item.amount_cents,v_agreement_item.due_on,p_paid_on);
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
