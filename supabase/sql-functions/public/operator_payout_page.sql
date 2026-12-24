CREATE OR REPLACE FUNCTION public.operator_payout_page(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_statuses text[] DEFAULT NULL::text[], p_store_id uuid DEFAULT NULL::uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_export boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if p_export is true and not (select private.operator_can('finance')) then
    raise exception 'export access required' using errcode='42501';
  end if;
  return private.payout_search_data(true,p_page,p_query,p_statuses,null,p_store_id,p_from,p_to,p_export);
end $$;
