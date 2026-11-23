-- Entry Pix creation, manual write-off, and charge cancellation must share the sale lock.
-- Keep the established implementations private and expose guarded service-only wrappers.
alter function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) set schema private;
alter function private.reserve_manual_payment_writeoff(text,uuid,date,bigint) rename to reserve_manual_payment_writeoff_unchecked;
revoke all on function private.reserve_manual_payment_writeoff_unchecked(text,uuid,date,bigint) from public,anon,authenticated;
grant execute on function private.reserve_manual_payment_writeoff_unchecked(text,uuid,date,bigint) to service_role;

create function public.reserve_manual_payment_writeoff(p_kind text,p_id uuid,p_paid_on date,p_received_cents bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb; v_charge_ids jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_kind='entry' then
    -- claim_asaas_operation also locks this sale before starting the provider request.
    perform 1 from public.sales where id=p_id for update;
    if exists(select 1 from public.asaas_operations o where o.kind='charge' and o.state in ('creating','uncertain')
      and o.remote_id is null and o.target_reference='entry:'||p_id::text) then
      return jsonb_build_object('busy',true);
    end if;
  end if;

  v_result:=private.reserve_manual_payment_writeoff_unchecked(p_kind,p_id,p_paid_on,p_received_cents);
  if p_kind='entry' and v_result ? 'reservation_id' then
    -- Include provider-created charges that were not attached to sales before a timeout or retry.
    select coalesce(jsonb_agg(charge_id),'[]'::jsonb) into v_charge_ids from (
      select jsonb_array_elements_text(coalesce(v_result->'charge_ids','[]'::jsonb)) as charge_id
      union
      select 'asaas:'||o.environment||':'||o.remote_id from public.asaas_operations o
      where o.kind='charge' and o.state in ('creating','created','uncertain') and o.remote_id is not null
        and o.target_reference='entry:'||p_id::text
    ) charges;
    v_result:=jsonb_set(v_result,'{charge_ids}',v_charge_ids,true);
  end if;
  return v_result;
end;
$$;
revoke all on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) from public,anon,authenticated;
grant execute on function public.reserve_manual_payment_writeoff(text,uuid,date,bigint) to service_role;

alter function public.invalidate_manual_payment_pix(uuid) set schema private;
alter function private.invalidate_manual_payment_pix(uuid) rename to invalidate_manual_payment_pix_unchecked;
revoke all on function private.invalidate_manual_payment_pix_unchecked(uuid) from public,anon,authenticated;
grant execute on function private.invalidate_manual_payment_pix_unchecked(uuid) to service_role;

create function public.invalidate_manual_payment_pix(p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_installment_id uuid; v_agreement_installment_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select sale_id,installment_id,agreement_installment_id into v_sale_id,v_installment_id,v_agreement_installment_id
    from public.sale_payment_creations where reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now();

  perform private.invalidate_manual_payment_pix_unchecked(p_reservation_id);
  if v_sale_id is not null and v_installment_id is null and v_agreement_installment_id is null then
    -- prepareManualWriteoff cancels returned remote charges before calling this RPC.
    update public.asaas_operations set state='closed',updated_at=now()
    where kind='charge' and state in ('creating','created','uncertain') and remote_id is not null
      and target_reference='entry:'||v_sale_id::text;
  end if;
end;
$$;
revoke all on function public.invalidate_manual_payment_pix(uuid) from public,anon,authenticated;
grant execute on function public.invalidate_manual_payment_pix(uuid) to service_role;

notify pgrst,'reload schema';
