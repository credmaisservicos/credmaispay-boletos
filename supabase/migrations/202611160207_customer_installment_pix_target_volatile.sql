-- The RPC refreshes the customer's session timestamp; PostgREST must run it in a read-write transaction.
alter function public.customer_installment_pix_target(text, uuid, integer) volatile;
