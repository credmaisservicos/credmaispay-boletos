-- Keep Asaas authorization environments attached to their remote IDs and reconcile only
-- cancellations confirmed by the provider while preserving the write-off reservation.
create or replace function public.reserve_manual_payment_writeoff(
  p_kind text,p_id uuid,p_paid_on date,p_received_cents bigint
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_charge_ids jsonb;
  v_authorizations jsonb;
  v_expected_authorizations integer;
  v_found_authorizations integer;
  v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;

  if p_kind='entry' then
    -- The entry writer uses this sale lock while a provider request has no remote ID yet.
    perform 1 from public.sales where id=p_id for update;
    if exists(select 1 from public.asaas_operations o
      where o.kind='charge' and o.state in ('creating','uncertain')
        and o.remote_id is null and o.target_reference='entry:'||p_id::text) then
      return jsonb_build_object('busy',true);
    end if;
  end if;

  v_result:=private.reserve_manual_payment_writeoff_unchecked(p_kind,p_id,p_paid_on,p_received_cents);
  if p_kind='entry' and v_result ? 'reservation_id' then
    -- Include provider-created entry charges that were not attached before a timeout or retry.
    select coalesce(jsonb_agg(charge_id),'[]'::jsonb) into v_charge_ids from (
      select jsonb_array_elements_text(coalesce(v_result->'charge_ids','[]'::jsonb)) as charge_id
      union
      select 'asaas:'||o.environment||':'||o.remote_id
      from public.asaas_operations o
      where o.kind='charge' and o.state in ('creating','created','uncertain')
        and o.remote_id is not null and o.target_reference='entry:'||p_id::text
    ) charges;
    v_result:=jsonb_set(v_result,'{charge_ids}',v_charge_ids,true);
  end if;

  if v_result ? 'reservation_id' then
    select sale_id into v_sale_id
    from public.sale_payment_creations
    where reservation_id=(v_result->>'reservation_id')::uuid and kind='manual_writeoff';
    if not found then raise exception 'write-off reservation disappeared' using errcode='22023'; end if;

    v_expected_authorizations:=jsonb_array_length(coalesce(v_result->'authorizations','[]'::jsonb));
    select count(*)::integer,
      coalesce(jsonb_agg(item.value||jsonb_build_object('environment',a.environment) order by a.id),'[]'::jsonb)
      into v_found_authorizations,v_authorizations
    from jsonb_array_elements(coalesce(v_result->'authorizations','[]'::jsonb)) item(value)
    join public.pix_automatic_authorizations a
      on a.id::text=item.value->>'id'
      and a.remote_id=item.value->>'remote_id'
      and a.sale_id=v_sale_id;
    if v_found_authorizations<>v_expected_authorizations then
      raise exception 'write-off authorization changed during reservation' using errcode='22023';
    end if;
    v_result:=jsonb_set(v_result,'{authorizations}',v_authorizations,true);
  end if;
  return v_result;
end;
$$;
revoke all on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) from public,anon,authenticated;
grant execute on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) to service_role;

create function public.reconcile_manual_payment_writeoff_cancellations(
  p_reservation_id uuid,p_charge_ids text[],p_authorization_ids uuid[]
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_claim public.sale_payment_creations;
  v_sale_id uuid;
  v_targets text[];
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_reservation_id is null or p_charge_ids is null or p_authorization_ids is null
    or cardinality(p_charge_ids)>120 or cardinality(p_authorization_ids)>120
    or array_position(p_charge_ids,null) is not null or array_position(p_authorization_ids,null) is not null
    or exists(select 1 from unnest(p_charge_ids) requested(charge_id)
      where charge_id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$') then
    raise exception 'invalid cancellation set' using errcode='22023';
  end if;

  -- Follow the sale-first lock order used by the payment reservation and charge writers.
  select sale_id into v_sale_id from public.sale_payment_creations
  where reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now();
  if not found then raise exception 'write-off reservation expired' using errcode='22023'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if not found then raise exception 'sale unavailable' using errcode='22023'; end if;
  select * into v_claim from public.sale_payment_creations
  where reservation_id=p_reservation_id and sale_id=v_sale_id
    and kind='manual_writeoff' and expires_at>now()
  for update;
  if not found then raise exception 'write-off reservation expired' using errcode='22023'; end if;

  v_targets:=array_remove(array[
    case when v_claim.installment_id is not null then 'installment:'||v_claim.installment_id::text end,
    case when v_claim.installment_id is not null then 'bundle:'||v_sale_id::text end,
    case when v_claim.installment_id is not null then 'payoff:'||v_sale_id::text end,
    case when v_claim.agreement_installment_id is not null then 'agreement_installment:'||v_claim.agreement_installment_id::text end,
    case when v_claim.installment_id is null and v_claim.agreement_installment_id is null then 'entry:'||v_sale_id::text end
  ],null);

  if exists(select 1 from unnest(p_charge_ids) requested(charge_id)
    where not (
      exists(select 1 from public.asaas_operations o
        where o.kind='charge' and o.state in ('creating','created','uncertain') and o.remote_id is not null
          and o.target_reference=any(v_targets)
          and requested.charge_id='asaas:'||o.environment||':'||o.remote_id)
      or exists(select 1 from public.installments i
        where i.id=v_claim.installment_id and i.sale_id=v_sale_id and i.provider_charge_id=requested.charge_id)
      or exists(select 1 from public.installment_bundles b
        where b.sale_id=v_sale_id and v_claim.installment_id is not null
          and b.installment_ids @> array[v_claim.installment_id]::uuid[] and b.charge_id=requested.charge_id)
      or exists(select 1 from public.sale_payoffs p
        where p.sale_id=v_sale_id and v_claim.installment_id is not null and p.charge_id=requested.charge_id)
      or exists(select 1 from public.agreement_installments ai
        where ai.id=v_claim.agreement_installment_id and ai.pix_charge_id=requested.charge_id)
      or exists(select 1 from public.sales s
        where s.id=v_sale_id and v_claim.installment_id is null and v_claim.agreement_installment_id is null
          and s.entry_charge_id=requested.charge_id)
    )) then
    raise exception 'cancellation set differs from write-off reservation' using errcode='22023';
  end if;

  if cardinality(p_authorization_ids)>0 and
    (v_claim.installment_id is not null or v_claim.agreement_installment_id is not null
      or exists(select 1 from unnest(p_authorization_ids) requested(authorization_id)
        where not exists(select 1 from public.pix_automatic_authorizations a
          where a.id=requested.authorization_id and a.sale_id=v_sale_id))) then
    raise exception 'authorization set differs from write-off reservation' using errcode='22023';
  end if;

  update public.asaas_operations o set state='closed',updated_at=now()
  where o.kind='charge' and o.state in ('creating','created','uncertain') and o.remote_id is not null
    and o.target_reference=any(v_targets)
    and ('asaas:'||o.environment||':'||o.remote_id)=any(p_charge_ids);

  update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
  where id=v_claim.installment_id and sale_id=v_sale_id and status not in ('paid','cancelled')
    and provider_charge_id=any(p_charge_ids);
  update public.installment_bundles set status='replaced',charge_expires_at=now()
  where sale_id=v_sale_id and status='open' and v_claim.installment_id is not null
    and installment_ids @> array[v_claim.installment_id]::uuid[] and charge_id=any(p_charge_ids);
  update public.sale_payoffs set status='replaced',charge_expires_at=now()
  where sale_id=v_sale_id and status='open' and v_claim.installment_id is not null
    and charge_id=any(p_charge_ids);
  update public.agreement_installments set pix_charge_id=null,pix_copy_paste=null,pix_expires_at=now(),boleto_url=null,digitable_line=null
  where id=v_claim.agreement_installment_id and status='open' and pix_charge_id=any(p_charge_ids);
  update public.sales set entry_charge_id=null,entry_pix_copy_paste=null,entry_charge_expires_at=now()
  where id=v_sale_id and v_claim.installment_id is null and v_claim.agreement_installment_id is null
    and entry_status='pending' and entry_charge_id=any(p_charge_ids);
  update public.pix_automatic_authorizations set status='cancelled',
    cancellation_reason=case when v_claim.installment_id is null and v_claim.agreement_installment_id is null
      then 'Baixa manual da entrada' else 'Baixa manual da parcela' end,
    updated_at=now()
  where sale_id=v_sale_id and id=any(p_authorization_ids) and status in ('created','active');
end;
$$;
revoke all on function public.reconcile_manual_payment_writeoff_cancellations(uuid,text[],uuid[]) from public,anon,authenticated;
grant execute on function public.reconcile_manual_payment_writeoff_cancellations(uuid,text[],uuid[]) to service_role;

notify pgrst,'reload schema';
