CREATE OR REPLACE FUNCTION public.orphan_customer_attachment_objects(p_limit integer DEFAULT 100) RETURNS TABLE(object_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select o.name
  from storage.objects o
  where o.bucket_id = 'customer-attachments'
    and o.created_at < now() - interval '1 hour'
    and (
      o.name ~ '^[0-9]{11}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
      or o.name ~ '^requests/[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
    )
    and not exists (
      select 1 from public.customer_request_attachments a where a.object_path = o.name
    )
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$_$;
