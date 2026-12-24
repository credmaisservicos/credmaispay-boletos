CREATE OR REPLACE FUNCTION public.store_commission_in_price_enabled(p_store_id uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return exists (select 1 from private.store_commission_price_eligibility e where e.store_id = p_store_id);
end;
$$;
