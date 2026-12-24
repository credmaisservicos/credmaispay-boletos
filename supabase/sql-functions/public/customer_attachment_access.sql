CREATE OR REPLACE FUNCTION public.customer_attachment_access(p_token text, p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token); a public.customer_request_attachments;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf is null then return null; end if;
  select * into a from public.customer_request_attachments where id=p_id and cpf=v_cpf;
  if not found then return null; end if;
  insert into public.audit_events(event_type,details) values('customer_attachment.customer_accessed',jsonb_build_object('attachment_id',a.id,'request_id',a.request_id));
  if a.storage_removed_at is not null then return '__retention_removed__'; end if;
  return a.object_path;
end $$;
