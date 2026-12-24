CREATE OR REPLACE FUNCTION public.register_customer_attachment(p_token text, p_request_id uuid, p_object_path text, p_mime text, p_size bigint) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_request_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf is null then return 'invalid_session'; end if;
  select id into v_request_id from public.customer_requests where id = p_request_id and cpf = v_cpf for update;
  if not found then return 'not_found'; end if;
  if coalesce(p_object_path, '') !~ ('^requests/' || p_request_id::text || '/[0-9a-f-]{36}[.](png|jpg|pdf)$')
    and (coalesce(p_object_path, '') !~ '^[0-9]{11}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
      or left(p_object_path, 12) <> (v_cpf || '/')) then
    return 'invalid';
  end if;
  if (select count(*) from public.customer_request_attachments where request_id = p_request_id) >= 5 then return 'too_many'; end if;
  insert into public.customer_request_attachments (request_id, cpf, object_path, mime_type, file_size_bytes)
  values (p_request_id, v_cpf, p_object_path, p_mime, p_size);
  return 'ok';
end; $_$;
