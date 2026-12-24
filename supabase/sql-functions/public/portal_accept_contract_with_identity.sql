CREATE OR REPLACE FUNCTION public.portal_accept_contract_with_identity(p_token text, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamp with time zone, p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text, p_identity_challenge text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid; v_result text; v_context text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  v_context := private.contract_identity_context('portal', p_token, p_identity_challenge);
  if v_context is null then return 'invalid_link'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;

  -- Link reissue locks the sale before revoking a link. Follow the same order here.
  perform 1 from public.sales where id = v_sale_id and status = 'active' for update;
  if not found then return 'no_contract'; end if;
  if not exists (select 1 from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and sale_id = v_sale_id and revoked_at is null and expires_at > now())
    then return 'invalid_link'; end if;

  perform set_config('app.contract_identity_context', v_context, true);
  v_result := public.portal_accept_contract_with_evidence(p_token, p_full_name, p_sha256, p_accepted, p_accepted_at,
    p_pdf_sha256, p_pdf_path, p_ip, p_user_agent);
  perform set_config('app.contract_identity_context', '', true);
  return v_result;
end;
$$;
