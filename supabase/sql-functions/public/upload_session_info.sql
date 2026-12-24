CREATE OR REPLACE FUNCTION public.upload_session_info(p_token text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_session public.upload_sessions;
begin
  if p_token is null or length(p_token) not between 40 and 60 then return null; end if;
  select * into v_session from public.upload_sessions
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and expires_at > now();
  if not found then return null; end if;
  return jsonb_build_object(
    'session_id', v_session.id, 'store_id', v_session.store_id, 'expires_at', v_session.expires_at,
    'created_at', v_session.created_at,
    'store_name', (select name from public.stores where id = v_session.store_id),
    'closed', exists(select 1 from public.pre_applications p where p.upload_session_id=v_session.id
      and p.store_id=v_session.store_id and (p.application_id is not null or p.status in ('converted','discarded'))),
    'statement_reference', (select to_char(p.created_at at time zone 'America/Sao_Paulo','YYYY-MM-DD')
      from public.pre_applications p where p.upload_session_id=v_session.id and p.store_id=v_session.store_id
      order by p.created_at desc, p.id desc limit 1),
    'company', (select p.buyer_company is not null from public.pre_applications p where p.upload_session_id = v_session.id
      and p.store_id = v_session.store_id order by p.created_at desc, p.id desc limit 1),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('slot', f.slot, 'created_at', f.created_at) order by f.created_at)
      from public.upload_session_files f where f.session_id = v_session.id
    ), '[]'::jsonb)
  );
end;
$$;
