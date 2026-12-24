CREATE OR REPLACE FUNCTION public.store_access_terms_context() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('id',t.document_id,'version',t.version,'title',t.title,'store_id',t.store_id,'body',t.body,
    'sha256',encode(extensions.digest(t.body,'sha256'),'hex'))
  from private.current_store_access_terms() t where t.required and btrim(t.body)<>'' and t.body !~ '\{\{|\}\}';
$$;
