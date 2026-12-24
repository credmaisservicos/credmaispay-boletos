CREATE OR REPLACE FUNCTION public.claim_promise_reminders(p_limit integer DEFAULT 50, p_pix boolean DEFAULT false) RETURNS TABLE(contact_id uuid, sale_id uuid, customer_name text, phone text, email text, protocol text, open_cents bigint, pay_token text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (r.payload->>'contact_id')::uuid,(r.payload->>'sale_id')::uuid,r.payload->>'customer_name',r.payload->>'phone',r.payload->>'email',r.payload->>'protocol',(r.payload->>'open_cents')::bigint,r.payload->>'pay_token'
  from public.claim_promise_deliveries(p_limit,p_pix) r where public.begin_operational_delivery(r.delivery_id,r.delivery_token);
$$;
