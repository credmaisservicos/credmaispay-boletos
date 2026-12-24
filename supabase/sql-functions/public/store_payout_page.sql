CREATE OR REPLACE FUNCTION public.store_payout_page(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_statuses text[] DEFAULT NULL::text[], p_source text DEFAULT NULL::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_export boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
 select private.payout_search_data(false,p_page,p_query,p_statuses,p_source,null,p_from,p_to,p_export);
$$;
