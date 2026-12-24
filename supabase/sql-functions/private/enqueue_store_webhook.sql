CREATE OR REPLACE FUNCTION private.enqueue_store_webhook(p_store_id uuid, p_type text, p_data jsonb) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into private.store_webhook_deliveries(id,endpoint_id,store_id,event_type,event)
  select event_id,e.id,e.store_id,p_type,jsonb_build_object('id',event_id,'type',p_type,'unit_id',e.store_id,
    'created_at',now(),'data',p_data)
  from private.store_webhook_endpoints e cross join (select gen_random_uuid() as event_id) v
  where e.store_id=p_store_id and e.disabled_at is null;
$$;
