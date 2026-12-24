CREATE OR REPLACE FUNCTION private.portal_view_before_contract_payment_gate(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
  v_sale_id uuid;
begin
  v_result := private.portal_view_before_entry_contract_consent(p_token);
  if v_result is null then return null; end if;
  select l.sale_id into v_sale_id from public.customer_portal_links l
  where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and l.revoked_at is null and l.expires_at > now();
  if v_sale_id is null then return null; end if;
  if not exists(select 1 from public.sale_contracts c where c.sale_id = v_sale_id and c.status = 'accepted') then
    v_result := jsonb_set(v_result, '{entry_pix}', 'null'::jsonb, true);
    v_result := jsonb_set(v_result, '{entry_pix_expires_at}', 'null'::jsonb, true);
  end if;
  return v_result;
end; $$;
