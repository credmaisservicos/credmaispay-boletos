CREATE OR REPLACE FUNCTION private.cancel_installment_base(p_installment_id uuid, p_reason text, p_reservation_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
