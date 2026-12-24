CREATE OR REPLACE FUNCTION public.portal_contract(p_token text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_link public.customer_portal_links; v_contract public.sale_contracts;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id and status <> 'cancelled';
  if not found then return null; end if;
  return jsonb_build_object('sale_id', v_contract.sale_id, 'status', v_contract.status, 'body', v_contract.body, 'sha256', v_contract.body_sha256,
    'accepted_at', v_contract.accepted_at, 'accepted_name', v_contract.accepted_name,
    'accepted_pdf_sha256', v_contract.accepted_pdf_sha256, 'accepted_pdf_path', v_contract.accepted_pdf_path, 'version', v_contract.template_version,
    'identity_required', v_contract.identity_required, 'cash_price_cents', (select s.cash_price_cents from public.sales s where s.id = v_contract.sale_id));
end;
$_$;
