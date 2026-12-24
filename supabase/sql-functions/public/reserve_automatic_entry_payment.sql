CREATE OR REPLACE FUNCTION public.reserve_automatic_entry_payment(p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform 1 from public.sales where id = p_sale_id for update;
  if not found or not private.needs_automatic_entry_charge(p_sale_id) then
    return jsonb_build_object('unavailable', true);
  end if;
  return public.reserve_entry_payment(p_sale_id, 'customer_pix');
end; $$;
