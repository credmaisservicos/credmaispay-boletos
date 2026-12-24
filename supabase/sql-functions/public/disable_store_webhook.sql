CREATE OR REPLACE FUNCTION public.disable_store_webhook(p_store_id uuid, p_endpoint_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_store_webhook_admin(p_store_id,true);
  perform 1 from public.stores where id=p_store_id for update;
  update private.store_webhook_endpoints set disabled_at=now()
    where id=p_endpoint_id and store_id=p_store_id and disabled_at is null;
  if not found then return exists(select 1 from private.store_webhook_endpoints where id=p_endpoint_id and store_id=p_store_id); end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'integration.webhook_disabled',jsonb_build_object('webhook_id',p_endpoint_id));
  return true;
end;
$$;
