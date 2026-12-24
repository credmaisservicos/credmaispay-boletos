CREATE OR REPLACE FUNCTION public.list_store_webhooks(p_store_id uuid) RETURNS TABLE(id uuid, endpoint_url text, enabled boolean, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_store_webhook_admin(p_store_id,false);
  return query select e.id,e.endpoint_url,e.disabled_at is null,e.created_at from private.store_webhook_endpoints e
    where e.store_id=p_store_id order by (e.disabled_at is null) desc,e.created_at desc,e.id desc limit 10;
end;
$$;
