CREATE OR REPLACE FUNCTION public.store_interests_export(p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_from date DEFAULT NULL::date, p_until date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.store_can('propostas_exportar')) then raise exception 'export permission required' using errcode = '42501'; end if;
  return private.store_interests_data(1,p_query,p_stage,p_from,p_until,null,5001);
end;
$$;
