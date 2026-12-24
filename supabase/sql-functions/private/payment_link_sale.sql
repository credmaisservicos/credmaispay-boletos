CREATE OR REPLACE FUNCTION private.payment_link_sale(p_token text) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select l.sale_id
  from public.payment_links l join public.sales s on s.id=l.sale_id
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and l.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
    and l.expires_at>now() and s.status='active' and private.sale_contract_payment_allowed(s.id);
$_$;
