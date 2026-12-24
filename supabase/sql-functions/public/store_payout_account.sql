CREATE OR REPLACE FUNCTION public.store_payout_account(p_store_id uuid) RETURNS TABLE(payout_method text, payout_destination text, payout_pix_key_type text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.payout_method,
    case when access.operator_access then s.payout_destination
      when nullif(s.payout_destination, '') is not null then '••••' || case when length(s.payout_destination) > 4 then right(s.payout_destination, 4) else '' end
    end,
    case when access.operator_access then s.payout_pix_key_type end
  from public.stores s cross join (select private.is_operator() as operator_access) access
  where s.id = p_store_id and (access.operator_access
    or (s.id = (select private.current_store_id()) and (select private.store_can('repasses_ler'))))
$$;
