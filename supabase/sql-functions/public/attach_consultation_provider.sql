CREATE OR REPLACE FUNCTION public.attach_consultation_provider(p_id uuid, p_provider_id text, p_sandbox boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_provider_id is null or length(p_provider_id) > 120 then raise exception 'invalid provider id' using errcode = '22023'; end if;
  update public.bureau_consultations set provider_id = p_provider_id, sandbox = coalesce(p_sandbox, false)
  where id = p_id and status = 'processando' and provider_id is null and provider_request_started_at is not null;
  if not found then raise exception 'consultation not claimed or pending' using errcode = '22023'; end if;
end; $$;
