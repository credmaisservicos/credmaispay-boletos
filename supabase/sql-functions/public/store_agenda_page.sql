CREATE OR REPLACE FUNCTION public.store_agenda_page(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_kind text DEFAULT ''::text, p_period text DEFAULT 'open'::text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$select private.store_agenda_data(p_page,p_query,p_kind,p_period,25);$$;
