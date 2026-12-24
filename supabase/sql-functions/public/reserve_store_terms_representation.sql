CREATE OR REPLACE FUNCTION public.reserve_store_terms_representation(p_kind text, p_extension text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_id uuid:=gen_random_uuid(); v_path text;
begin
  if not (select private.is_store_admin()) or not exists(select 1 from public.store_terms_pilot where store_id=v_store and enabled) then
    raise exception 'unit is not authorized' using errcode='42501';
  end if;
  if p_kind is null or p_kind not in ('contrato_social','procuracao','ccmei') or p_extension is null or p_extension not in ('pdf','jpg','png') then
    raise exception 'invalid representation document' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store_terms_representation:'||v_store::text||':'||v_actor::text,0));
  update public.store_terms_representation set status='upload_expired'
  where store_id=v_store and representative_id=v_actor and status='uploading' and created_at<now()-interval '15 minutes';
  if (select count(*) from public.store_terms_representation where store_id=v_store and representative_id=v_actor and created_at>now()-interval '1 hour')>=3 then
    raise exception 'too many representation documents' using errcode='55000';
  end if;
  v_path:=v_store::text||'/'||v_id::text||'.'||p_extension;
  insert into public.store_terms_representation(id,store_id,representative_id,kind,object_path)
  values(v_id,v_store,v_actor,p_kind,v_path);
  return jsonb_build_object('id',v_id,'path',v_path);
end;
$$;
