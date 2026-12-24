CREATE OR REPLACE FUNCTION public.cancel_installment(p_installment_id uuid, p_reason text, p_reservation_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_reservation_id is null then
    select s.id into v_sale from public.sales s join public.installments i on i.sale_id=s.id
    where i.id=p_installment_id for update of s;
    if exists(select 1 from public.pix_automatic_authorizations a where a.sale_id=v_sale and a.status in ('created','active')) then
      raise exception 'verified installment cancellation required' using errcode='22023';
    end if;
  end if;
  perform private.cancel_installment_base(p_installment_id,p_reason,p_reservation_id);
end;
$$;
