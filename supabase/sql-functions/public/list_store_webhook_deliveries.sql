CREATE OR REPLACE FUNCTION public.list_store_webhook_deliveries(p_store_id uuid) RETURNS TABLE(delivery_id uuid, event_type text, status text, attempt integer, created_at timestamp with time zone, next_attempt_at timestamp with time zone, last_status integer, last_error text, can_retry boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_store_webhook_admin(p_store_id,false);
  return query select d.id,d.event_type,
    case when d.status='delivered' then 'delivered' when e.disabled_at is not null then 'disabled'
      when d.expires_at<=now() then 'expired' else d.status end,
    d.attempt,d.created_at,d.next_attempt_at,d.last_status,d.last_error,
    e.disabled_at is null and d.status<>'delivered' and (d.status='failed' or d.expires_at<=now())
      and (d.lease_until is null or d.lease_until<=now())
  from private.store_webhook_deliveries d join private.store_webhook_endpoints e on e.id=d.endpoint_id and e.store_id=d.store_id
  where d.store_id=p_store_id order by d.created_at desc,d.id desc limit 100;
end;
$$;
