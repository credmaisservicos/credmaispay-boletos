CREATE OR REPLACE FUNCTION public.customer_data_export(p_cpf text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_original jsonb; v_cpf text:=regexp_replace(coalesce(p_cpf,''),'\D','','g');
begin
  if not (select private.operator_can('admin')) then raise exception 'export access required' using errcode='42501'; end if;
  v_original:=private.customer_data_export(v_cpf);
  return v_original||jsonb_build_object(
    'request_history',coalesce((select jsonb_agg(to_jsonb(e)) from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf),'[]'::jsonb),
    'attachment_versions',coalesce((select jsonb_agg(to_jsonb(t)) from (select id,request_id,mime_type,file_size_bytes,created_at,superseded_by from public.customer_request_attachments where cpf=v_cpf) t),'[]'::jsonb),
    'activity_preferences',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_activity_preferences t where cpf=v_cpf),'[]'::jsonb));
end $$;
