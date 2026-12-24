CREATE OR REPLACE FUNCTION public.get_bureau_consultation_result(p_consultation_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_results jsonb; v_status text;
begin
  perform public.audit_bureau_consultation_access_v2(p_consultation_id, 'view');
  select results, status into v_results, v_status from public.bureau_consultations where id = p_consultation_id;
  if v_status <> 'concluido' then return null; end if;
  return v_results;
end;
$$;
