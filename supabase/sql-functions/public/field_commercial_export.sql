CREATE OR REPLACE FUNCTION public.field_commercial_export(p_month date, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_owner text DEFAULT ''::text, p_notice text DEFAULT ''::text, p_until date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$select private.field_commercial_data(p_month,1,p_query,p_stage,p_owner,p_notice,p_until,false,null,1,5001);$$;
