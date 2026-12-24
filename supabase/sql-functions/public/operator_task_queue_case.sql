CREATE OR REPLACE FUNCTION public.operator_task_queue_case(p_protocol_type text, p_protocol_id uuid, p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_status text DEFAULT 'open'::text, p_priority text DEFAULT ''::text, p_scope text DEFAULT 'responsible'::text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$select private.operator_task_queue_data(p_page,p_query,p_status,p_priority,p_scope,p_protocol_type,p_protocol_id);$$;
