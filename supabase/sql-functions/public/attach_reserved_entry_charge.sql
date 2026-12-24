CREATE OR REPLACE FUNCTION public.attach_reserved_entry_charge(p_sale_id uuid, p_reservation_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_method text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform 1 from public.sales where id=p_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id
    and kind='entry' and expires_at>now()) then raise exception 'entry reservation expired' using errcode='22023'; end if;
  perform public.attach_entry_charge(p_sale_id,p_charge_id,p_copy_paste,p_expires_at,p_method);
  delete from public.sale_payment_creations where sale_id=p_sale_id and reservation_id=p_reservation_id;
end;
$$;
