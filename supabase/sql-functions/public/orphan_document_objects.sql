CREATE OR REPLACE FUNCTION public.orphan_document_objects(p_limit integer DEFAULT 100) RETURNS TABLE(object_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'application-documents'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.application_documents d where d.object_path = o.name)
    and not exists (
      select 1
      from public.upload_session_files f
      join public.upload_sessions s on s.id = f.session_id
      where f.object_path = o.name
        and s.expires_at > now()
    )
    and not exists (
      select 1
      from public.upload_session_files f
      join public.pre_applications p on p.upload_session_id = f.session_id
      where f.object_path = o.name
        and p.status <> 'discarded'
    )
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;
