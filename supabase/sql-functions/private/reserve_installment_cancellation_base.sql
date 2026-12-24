CREATE OR REPLACE FUNCTION private.reserve_installment_cancellation_base(p_installment_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
