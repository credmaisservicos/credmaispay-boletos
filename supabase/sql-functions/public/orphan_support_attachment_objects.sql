CREATE OR REPLACE FUNCTION public.orphan_support_attachment_objects(p_limit integer DEFAULT 100) RETURNS TABLE(object_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select o.name
  from storage.objects o
  where o.bucket_id = 'support-attachments'
    and o.created_at < now() - interval '1 day'
    and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
    and not exists (
      select 1 from public.support_attachments a where a.object_path = o.name
    )
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$_$;
