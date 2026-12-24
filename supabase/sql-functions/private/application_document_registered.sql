CREATE OR REPLACE FUNCTION private.application_document_registered(p_object_path text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.application_documents d where d.object_path = p_object_path
  )
$$;
