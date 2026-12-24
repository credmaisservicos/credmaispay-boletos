CREATE OR REPLACE FUNCTION public.attach_reserved_asaas_boleto(p_reservation_id uuid, p_id uuid, p_charge text, p_url text, p_line text, p_amount bigint, p_copy text, p_expiry timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select sale_id into v_sale_id from public.installments where id=p_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations c where c.reservation_id=p_reservation_id and c.sale_id=v_sale_id
    and c.installment_id=p_id and c.kind='boleto' and c.expires_at>now()) then
    raise exception 'payment creation reservation expired' using errcode='22023';
  end if;
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
  perform public.attach_asaas_boleto('installment',p_id,p_charge,p_url,p_line,p_amount,p_copy,p_expiry);
end;
$$;
