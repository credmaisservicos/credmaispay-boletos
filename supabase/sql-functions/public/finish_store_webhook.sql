CREATE OR REPLACE FUNCTION public.finish_store_webhook(p_delivery_id uuid, p_lease_id uuid, p_http_status integer, p_error text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare row_status private.store_webhook_deliveries; delay interval; succeeded boolean;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  succeeded:=p_error is null and coalesce(p_http_status between 200 and 299,false);
  if not succeeded and (p_error is null or p_error not in ('invalid_destination','dns_failed','invalid_secret','timeout','connection_failed','response_too_large','remote_rejected')) then
    raise exception 'invalid webhook result' using errcode='22023';
  end if;
  select d.* into row_status from private.store_webhook_deliveries d where d.id=p_delivery_id and d.lease_id=p_lease_id
    and d.status='sending' and d.lease_until>now() for update;
  if not found then return false; end if;
  delay:=(array[interval '1 minute',interval '5 minutes',interval '15 minutes',interval '1 hour',interval '3 hours',interval '6 hours',interval '12 hours'])[row_status.attempt];
  update private.store_webhook_deliveries d set lease_id=null,lease_until=null,last_status=p_http_status,last_error=p_error,
    status=case when succeeded then 'delivered' when p_error in ('invalid_destination','invalid_secret') or delay is null or now()+delay>=d.expires_at then 'failed' else 'pending' end,
    next_attempt_at=coalesce(now()+delay,now()),delivered_at=case when succeeded then now() end
    where d.id=row_status.id;
  return true;
end;
$$;
