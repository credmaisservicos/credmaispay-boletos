CREATE OR REPLACE FUNCTION public.post_application_attachment(p_application_id uuid, p_object_path text, p_mime text, p_size bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not ((select private.operator_can('credit')) or (select private.store_can('propostas_complementar'))) then
    raise exception 'attachment access denied' using errcode='42501';
  end if;
  return private.post_application_attachment_before_operator_scope(p_application_id,p_object_path,p_mime,p_size);
end $$;
