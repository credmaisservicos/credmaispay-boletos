CREATE OR REPLACE FUNCTION public.customer_request_details(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return jsonb_build_object(
    'events',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.request_id,e.actor_kind,e.event_type,e.body,e.created_at from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf order by e.created_at desc,e.id limit 1000)t),'[]'::jsonb),
    'attachments',coalesce((select jsonb_agg(to_jsonb(t)) from(select a.id,a.request_id,a.mime_type,a.file_size_bytes,a.created_at,a.superseded_by,a.storage_removed_at from public.customer_request_attachments a where a.cpf=v_cpf order by a.created_at desc limit 1000)t),'[]'::jsonb));
end $$;
