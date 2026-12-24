CREATE OR REPLACE FUNCTION public.create_upload_session() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_token text; v_id uuid;
begin
  if not (select private.is_operator()) and not ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar'))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if (select count(*) from public.upload_sessions where store_id = v_store and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many sessions' using errcode = '54000';
  end if;
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.upload_sessions (store_id, token_hash, created_by) values (v_store, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid())) returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end; $$;
