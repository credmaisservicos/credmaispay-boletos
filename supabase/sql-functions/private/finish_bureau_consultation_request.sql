CREATE OR REPLACE FUNCTION private.finish_bureau_consultation_request(p_nonce uuid, p_consultation_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update private.bureau_consultation_requests set consultation_id = p_consultation_id
  where request_nonce = p_nonce and actor_id = (select auth.uid()) and consultation_id is null;
  if not found then raise exception 'request_nonce_indisponivel' using errcode = '40001'; end if;
end; $$;
