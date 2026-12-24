CREATE OR REPLACE FUNCTION private.issue_payment_link(p_sale_id uuid, p_purpose text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_token text;
begin
  select store_id into v_store from public.sales s
  where s.id=p_sale_id and s.status='active' and private.sale_contract_payment_allowed(s.id);
  if v_store is null then return null; end if;
  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  insert into public.payment_links (store_id, sale_id, token_hash, purpose, expires_at)
  values (v_store, p_sale_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), p_purpose, now() + interval '7 days');
  return v_token;
end; $$;
