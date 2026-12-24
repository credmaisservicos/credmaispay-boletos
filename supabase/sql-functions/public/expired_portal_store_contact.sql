CREATE OR REPLACE FUNCTION public.expired_portal_store_contact(p_token text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select jsonb_build_object('whatsapp', '55' || unit.whatsapp)
  from public.customer_portal_links l
  join public.sales sale on sale.id = l.sale_id and sale.store_id = l.store_id and sale.status = 'active'
  join public.sale_contracts contract on contract.sale_id = sale.id and contract.store_id = sale.store_id and contract.status = 'pending'
  join public.stores unit on unit.id = l.store_id and unit.active
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and l.token_hash = encode(extensions.digest(p_token,'sha256'),'hex')
    and l.revoked_at is null and l.expires_at <= now();
$_$;
