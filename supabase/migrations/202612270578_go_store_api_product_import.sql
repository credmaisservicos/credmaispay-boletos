-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: public.go_store_api_import_products
CREATE OR REPLACE FUNCTION public.go_store_api_authorize_product_import(p_key_hash text, p_origin_hash text, p_environment text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_auth jsonb;
begin
  if not pg_catalog.pg_has_role(session_user,'credmais_go_partner_api','member') then
    raise exception 'Go partner API role required' using errcode='42501';
  end if;
  perform pg_catalog.set_config('request.jwt.claim.role','service_role',true);
  v_auth:=public.authorize_store_api_request(p_key_hash,p_origin_hash,p_environment,'produtos:gravar');
  return pg_catalog.jsonb_build_object('auth',v_auth);
end;
$$;

CREATE OR REPLACE FUNCTION public.go_store_api_import_products(p_key_id uuid, p_key_hash text, p_environment text, p_idempotency_key text, p_rows jsonb, p_mode text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_import jsonb;
  v_key_matches boolean;
begin
  if not pg_catalog.pg_has_role(session_user,'credmais_go_partner_api','member') then
    raise exception 'Go partner API role required' using errcode='42501';
  end if;
  perform pg_catalog.set_config('request.jwt.claim.role','service_role',true);
  select exists(
    select 1 from private.api_keys k
    where k.id=p_key_id and k.key_hash=pg_catalog.decode(p_key_hash,'hex')
      and k.environment=p_environment and k.revoked_at is null
    for update
  ) into v_key_matches;
  if not v_key_matches then raise exception 'Go import preflight identity changed' using errcode='42501'; end if;
  v_import:=public.import_store_api_products(p_key_id,p_idempotency_key,p_rows,p_mode);
  return pg_catalog.jsonb_build_object('auth',pg_catalog.jsonb_build_object('result','ok'),'import',v_import);
end;
$$;

REVOKE ALL ON FUNCTION public.go_store_api_authorize_product_import(text,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.go_store_api_authorize_product_import(text,text,text) TO credmais_go_partner_api;
REVOKE ALL ON FUNCTION public.go_store_api_import_products(uuid,text,text,text,jsonb,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.go_store_api_import_products(uuid,text,text,text,jsonb,text) TO credmais_go_partner_api;
-- end function: public.go_store_api_import_products
