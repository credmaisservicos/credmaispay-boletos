CREATE OR REPLACE FUNCTION public.release_sale_payment_creation(p_reservation_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.sale_payment_creations where reservation_id=p_reservation_id;
  if found then perform 1 from public.sales where id=v_sale_id for update; end if;
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
