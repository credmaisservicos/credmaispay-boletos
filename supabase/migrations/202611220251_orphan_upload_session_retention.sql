-- Preserve phone-upload objects while their upload session can still be used to finish a field application.
create or replace function public.orphan_document_objects(p_limit integer default 100)
returns table (object_name text)
language sql
stable
security definer
set search_path = ''
as $$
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
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

revoke all on function public.orphan_document_objects(integer) from public, anon, authenticated;
grant execute on function public.orphan_document_objects(integer) to service_role;
