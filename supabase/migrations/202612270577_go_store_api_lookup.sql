-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: public.go_store_api_lookup
CREATE OR REPLACE FUNCTION public.go_store_api_lookup(p_key_hash text, p_origin_hash text, p_environment text, p_resource text, p_lookup text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_auth jsonb;
  v_resource jsonb;
  v_key_id uuid;
  v_scope text;
begin
  if not pg_catalog.pg_has_role(session_user,'credmais_go_partner_api','member') then
    raise exception 'Go partner API role required' using errcode='42501';
  end if;
  if p_resource='clientes' then
    v_scope:='clientes:ler';
  elsif p_resource='solicitacoes' then
    v_scope:='solicitacoes:ler';
  else
    raise exception 'invalid API resource' using errcode='22023';
  end if;
  perform pg_catalog.set_config('request.jwt.claim.role','service_role',true);
  v_auth:=public.authorize_store_api_request(p_key_hash,p_origin_hash,p_environment,v_scope);
  if v_auth->>'result' is distinct from 'ok' then return pg_catalog.jsonb_build_object('auth',v_auth); end if;
  v_key_id:=(v_auth->>'key_id')::uuid;
  v_resource:=public.lookup_store_api_resource(v_key_id,p_resource,p_lookup);
  return pg_catalog.jsonb_build_object('auth',v_auth,'resource',v_resource);
end;
$$;

REVOKE ALL ON FUNCTION public.go_store_api_lookup(text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.go_store_api_lookup(text,text,text,text,text) TO credmais_go_partner_api;
-- end function: public.go_store_api_lookup
