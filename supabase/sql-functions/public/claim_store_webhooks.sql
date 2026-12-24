CREATE OR REPLACE FUNCTION public.claim_store_webhooks(p_limit integer DEFAULT 10) RETURNS TABLE(delivery_id uuid, lease_id uuid, store_id uuid, endpoint_id uuid, endpoint_url text, secret_box text, event jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  with expired as (
    select d.id from private.store_webhook_deliveries d where d.status in ('pending','sending')
      and d.expires_at<=now() and (d.lease_until is null or d.lease_until<=now())
    order by d.expires_at,d.id limit 100 for update skip locked
  ) update private.store_webhook_deliveries d set status='failed',lease_id=null,lease_until=null,last_error='expired'
    from expired where d.id=expired.id;
  return query with due as (
    select d.id from private.store_webhook_deliveries d join private.store_webhook_endpoints e on e.id=d.endpoint_id and e.store_id=d.store_id
    where e.disabled_at is null and d.status in ('pending','sending') and d.next_attempt_at<=now()
      and d.expires_at>now() and (d.lease_until is null or d.lease_until<=now())
    order by d.next_attempt_at,d.id limit greatest(1,least(coalesce(p_limit,10),20)) for update of d skip locked
  ), claimed as (
    update private.store_webhook_deliveries d set status='sending',attempt=d.attempt+1,lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    from due where d.id=due.id returning d.*
  ) select c.id,c.lease_id,c.store_id,c.endpoint_id,e.endpoint_url,e.secret_box,c.event
    from claimed c join private.store_webhook_endpoints e on e.id=c.endpoint_id and e.store_id=c.store_id;
end;
$$;
