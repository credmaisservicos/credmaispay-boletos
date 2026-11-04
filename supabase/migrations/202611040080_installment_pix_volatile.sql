-- The customer session check updates last_seen_at, so functions that call it cannot be STABLE (see 202611010045).
alter function public.customer_installment_pix_target(text, uuid, integer) volatile;
