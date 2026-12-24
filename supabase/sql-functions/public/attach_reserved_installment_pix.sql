CREATE OR REPLACE FUNCTION public.attach_reserved_installment_pix(p_installment_id uuid, p_reservation_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_amount_cents bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform 1 from public.sales s join public.installments i on i.sale_id=s.id where i.id=p_installment_id for update of s;
  if not exists(select 1 from public.sale_payment_creations c join public.installments i on i.sale_id=c.sale_id
    where c.reservation_id=p_reservation_id and c.kind='installment' and c.installment_id=p_installment_id and c.expires_at>now()) then
    return jsonb_build_object('unavailable',true);
  end if;
  v_result := public.complete_installment_pix('installment',p_installment_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
  return v_result;
end;
$$;
