-- The customer session check updates last_seen_at, so functions that call it cannot be STABLE.
alter function public.customer_sessions_list(text) volatile;
alter function public.customer_agreement_proposals(text) volatile;
