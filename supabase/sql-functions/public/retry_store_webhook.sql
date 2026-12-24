CREATE OR REPLACE FUNCTION public.retry_store_webhook(p_store_id uuid, p_delivery_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_store_webhook_admin(p_store_id,true);
  if coalesce(public.store_billing_block(p_store_id),true) then raise exception 'unit is blocked' using errcode='42501'; end if;
  update private.store_webhook_deliveries d set status='pending',attempt=0,lease_id=null,lease_until=null,
    expires_at=now()+interval '24 hours',next_attempt_at=now()
  from private.store_webhook_endpoints e where d.store_id=p_store_id and d.id=p_delivery_id and e.id=d.endpoint_id
    and e.disabled_at is null and d.status<>'delivered' and (d.status='failed' or d.expires_at<=now())
    and (d.lease_until is null or d.lease_until<=now());
  if not found then return false; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'integration.webhook_retried',jsonb_build_object('delivery_id',p_delivery_id));
  return true;
end;
$$;
