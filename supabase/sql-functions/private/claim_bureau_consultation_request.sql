CREATE OR REPLACE FUNCTION private.claim_bureau_consultation_request(p_nonce uuid, p_flow text, p_arguments jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_actor uuid := (select auth.uid());
  v_fingerprint text;
  v_request private.bureau_consultation_requests;
begin
  if p_nonce is null or p_flow not in ('store', 'application', 'free') or p_arguments is null or v_actor is null then
    raise exception 'request_nonce_obrigatorio' using errcode = '22023';
  end if;
  v_fingerprint := encode(extensions.digest(convert_to(p_arguments::text, 'UTF8'), 'sha256'), 'hex');
  insert into private.bureau_consultation_requests (request_nonce, actor_id, flow, fingerprint)
  values (p_nonce, v_actor, p_flow, v_fingerprint)
  on conflict (request_nonce) do nothing;
  if found then return null; end if;

  select * into v_request from private.bureau_consultation_requests where request_nonce = p_nonce for update;
  if not found then raise exception 'request_nonce_indisponivel' using errcode = '40001'; end if;
  if v_request.actor_id <> v_actor or v_request.flow <> p_flow or v_request.fingerprint <> v_fingerprint then
    raise exception 'nonce_reutilizada' using errcode = '22023';
  end if;
  if v_request.consultation_id is null then raise exception 'request_nonce_indisponivel' using errcode = '40001'; end if;
  return v_request.consultation_id;
end; $$;
