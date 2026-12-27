-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: public.go_store_api_product
CREATE OR REPLACE FUNCTION public.go_store_api_product(p_key_hash text, p_origin_hash text, p_environment text, p_query_valid boolean, p_sku text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_auth jsonb;
  v_product jsonb;
  v_key_id uuid;
begin
  if not pg_catalog.pg_has_role(session_user,'credmais_go_partner_api','member') then
    raise exception 'Go partner API role required' using errcode='42501';
  end if;
  perform pg_catalog.set_config('request.jwt.claim.role','service_role',true);
  v_auth:=public.authorize_store_api_request(p_key_hash,p_origin_hash,p_environment,'produtos:ler');
  if v_auth->>'result' is distinct from 'ok' then return pg_catalog.jsonb_build_object('auth',v_auth); end if;
  if p_query_valid is distinct from true then return pg_catalog.jsonb_build_object('auth',v_auth,'query_invalid',true); end if;
  v_key_id:=(v_auth->>'key_id')::uuid;
  v_product:=public.read_store_api_product(v_key_id,p_sku);
  return pg_catalog.jsonb_build_object('auth',v_auth,'product',v_product);
end;
$$;

REVOKE ALL ON FUNCTION public.go_store_api_product(text,text,text,boolean,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.go_store_api_product(text,text,text,boolean,text) TO credmais_go_partner_api;
-- end function: public.go_store_api_product
