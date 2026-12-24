CREATE OR REPLACE FUNCTION private.import_store_api_batch(p_key_id uuid, p_operation text, p_idempotency_key text, p_rows jsonb, p_mode text, p_basis_confirmed boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid;
  v_actor uuid;
  v_scope text;
  v_can_read boolean;
  v_job uuid;
  v_body bytea;
  v_request bytea;
  v_saved private.store_api_idempotency;
  v_reply jsonb;
  v_now timestamptz:=statement_timestamp();
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  v_scope:=case p_operation when 'products.import' then 'produtos:gravar' when 'customers.import' then 'clientes:gravar' end;
  if v_scope is null then raise exception 'invalid import operation' using errcode='22023'; end if;
  select created_by,'clientes:ler'=any(scopes) into v_actor,v_can_read
    from private.api_keys where id=p_key_id and revoked_at is null for update;
  if not found or v_actor is null then raise exception 'issuer unavailable' using errcode='42501'; end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{1,128}$'
    or p_mode is null or p_mode not in ('fill_missing','overwrite') or jsonb_typeof(p_rows) is distinct from 'array'
    or octet_length(p_rows::text)>262144 then raise exception 'invalid import request' using errcode='22023'; end if;
  if p_operation='customers.import' and p_basis_confirmed is distinct from true then
    raise exception 'store declaration required' using errcode='22023';
  end if;
  v_body:=extensions.digest(jsonb_build_array(p_mode,p_rows)::text,'sha256');
  v_request:=extensions.digest(p_idempotency_key,'sha256');

  insert into private.store_api_idempotency(store_id,key_id,operation,request_hash,body_hash,expires_at)
  values(v_store,p_key_id,p_operation,v_request,v_body,v_now+interval '24 hours')
  on conflict(store_id,key_id,operation,request_hash) do nothing;
  select * into v_saved from private.store_api_idempotency
    where store_id=v_store and key_id=p_key_id and operation=p_operation and request_hash=v_request for update;
  if v_saved.expires_at>v_now and v_saved.reply is not null then
    if v_saved.body_hash<>v_body then return '{"status":"conflict"}'::jsonb; end if;
    return jsonb_build_object('status','completed','replayed',true,'result',v_saved.reply);
  end if;

  if p_operation='customers.import' then
    v_job:=private.stage_store_customer_import(v_store,v_actor,p_rows,p_mode,'api',v_can_read,v_can_read,v_can_read);
    v_reply:=private.apply_store_customer_import_for_unit(v_store,v_actor,v_job,v_can_read,v_can_read,v_can_read);
  else
    perform pg_advisory_xact_lock(hashtextextended('product-import:'||v_store::text,0));
    v_job:=private.stage_store_product_import(v_store,v_actor,p_rows,p_mode,'api');
    v_reply:=private.apply_store_product_import_for_unit(v_store,v_actor,v_job);
  end if;
  v_reply:=v_reply||jsonb_build_object('import_id',v_job,'errors',coalesce((
    select jsonb_agg(jsonb_build_object('row',r.row_number,'codes',r.error_codes) order by r.row_number)
    from public.import_rows r where r.job_id=v_job and r.store_id=v_store and r.status='rejected'
  ),'[]'::jsonb));
  update private.store_api_idempotency set body_hash=v_body,expires_at=v_now+interval '24 hours',reply=v_reply
    where store_id=v_store and key_id=p_key_id and operation=p_operation and request_hash=v_request;
  return jsonb_build_object('status','completed','replayed',false,'result',v_reply);
end;
$_$;
