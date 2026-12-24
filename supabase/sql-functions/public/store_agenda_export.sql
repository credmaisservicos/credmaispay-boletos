CREATE OR REPLACE FUNCTION public.store_agenda_export(p_query text DEFAULT ''::text, p_kind text DEFAULT ''::text, p_period text DEFAULT 'open'::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.store_can('propostas_exportar')) then raise exception 'export permission required' using errcode = '42501'; end if;
  return private.store_agenda_data(1,p_query,p_kind,p_period,5001);
end;
$$;
