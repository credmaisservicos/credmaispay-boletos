CREATE OR REPLACE FUNCTION public.field_commercial_page(p_month date, p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_owner text DEFAULT ''::text, p_notice text DEFAULT ''::text, p_until date DEFAULT NULL::date, p_agenda boolean DEFAULT false, p_focus uuid DEFAULT NULL::uuid, p_history_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$select private.field_commercial_data(p_month,p_page,p_query,p_stage,p_owner,p_notice,p_until,p_agenda,p_focus,p_history_page,25);$$;
