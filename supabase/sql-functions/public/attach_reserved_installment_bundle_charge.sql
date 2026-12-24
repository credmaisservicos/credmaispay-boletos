CREATE OR REPLACE FUNCTION public.attach_reserved_installment_bundle_charge(p_sale_id uuid, p_reservation_id uuid, p_numbers integer[], p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_amount_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform 1 from public.sales where id=p_sale_id for update;
  if not exists(select 1 from public.sale_payment_creations c where c.reservation_id=p_reservation_id and c.sale_id=p_sale_id
    and c.kind='bundle' and c.bundle_numbers=(select array_agg(n order by n) from (select distinct x as n from unnest(p_numbers) as x) normalized)
    and c.expires_at>now()) then raise exception 'bundle reservation expired' using errcode='22023'; end if;
  perform public.attach_installment_bundle_charge(p_sale_id,p_numbers,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
end;
$$;
