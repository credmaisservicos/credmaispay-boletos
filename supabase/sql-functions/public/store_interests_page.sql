CREATE OR REPLACE FUNCTION public.store_interests_page(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_from date DEFAULT NULL::date, p_until date DEFAULT NULL::date, p_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$select private.store_interests_data(p_page,p_query,p_stage,p_from,p_until,p_id,20);$$;
