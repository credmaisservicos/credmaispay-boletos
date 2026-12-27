-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

CREATE ROLE credmais_go_partner_api NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA public TO credmais_go_partner_api;

-- function: public.go_store_api_list
CREATE OR REPLACE FUNCTION public.go_store_api_list(p_key_hash text, p_origin_hash text, p_environment text, p_resource text, p_query_valid boolean, p_since timestamp with time zone, p_limit integer, p_changes boolean, p_before_at timestamp with time zone, p_before_id uuid, p_after_at timestamp with time zone, p_after_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_scope text;
  v_auth jsonb;
  v_page jsonb;
  v_key_id uuid;
begin
  if not pg_catalog.pg_has_role(session_user,'credmais_go_partner_api','member') then
    raise exception 'Go partner API role required' using errcode='42501';
  end if;
  v_scope:=case p_resource when 'vendas' then 'vendas:ler' when 'antecipacoes' then 'antecipacoes:ler' when 'produtos' then 'produtos:ler'
    when 'clientes' then 'clientes:ler' when 'parcelas' then 'parcelas:ler' end;
  if v_scope is null then raise exception 'invalid API resource' using errcode='22023'; end if;
  perform pg_catalog.set_config('request.jwt.claim.role','service_role',true);
  v_auth:=public.authorize_store_api_request(p_key_hash,p_origin_hash,p_environment,v_scope);
  if v_auth->>'result' is distinct from 'ok' then return pg_catalog.jsonb_build_object('auth',v_auth); end if;
  if p_query_valid is distinct from true then return pg_catalog.jsonb_build_object('auth',v_auth,'query_invalid',true); end if;
  v_key_id:=(v_auth->>'key_id')::uuid;
  if p_changes then
    v_page:=public.list_store_api_changes(v_key_id,p_resource,p_since,p_limit,p_after_at,p_after_id);
  else
    v_page:=public.list_store_api_resources(v_key_id,p_resource,p_since,p_limit,p_before_at,p_before_id);
  end if;
  return pg_catalog.jsonb_build_object('auth',v_auth,'page',v_page);
end;
$$;

REVOKE ALL ON FUNCTION public.go_store_api_list(text,text,text,text,boolean,timestamp with time zone,integer,boolean,timestamp with time zone,uuid,timestamp with time zone,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.go_store_api_list(text,text,text,text,boolean,timestamp with time zone,integer,boolean,timestamp with time zone,uuid,timestamp with time zone,uuid) TO credmais_go_partner_api;
-- end function: public.go_store_api_list
