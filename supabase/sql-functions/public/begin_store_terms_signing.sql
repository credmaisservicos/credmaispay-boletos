CREATE OR REPLACE FUNCTION public.begin_store_terms_signing(p_offer uuid, p_actor uuid, p_id uuid, p_phone_hash text, p_email_hash text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_context record;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select store_id into v_store from public.store_terms_offers where id=p_offer and representative_id=p_actor;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('store_terms_signing:'||v_store::text,0));
  delete from private.store_terms_signing_challenges where store_id=v_store and created_at<now()-interval '1 day';
  select * into v_context from private.available_store_terms_offer(v_store,p_actor) where offer_id=p_offer;
  if not found or exists(select 1 from public.store_terms_acceptances where store_id=v_store and document_id=v_context.document_id and accepted_by=p_actor) then
    return null;
  end if;
  if exists(select 1 from private.store_terms_signing_challenges where store_id=v_store and offer_id=p_offer and actor_id=p_actor
    and consumed_at is null and created_at>now()-interval '10 minutes')
    or (select count(*) from private.store_terms_signing_challenges where store_id=v_store and created_at>now()-interval '1 hour')>=3 then
    return null;
  end if;
  insert into private.store_terms_signing_challenges(id,offer_id,store_id,actor_id,phone,email,phone_hash,email_hash)
  values(p_id,p_offer,v_store,p_actor,v_context.phone,v_context.email,p_phone_hash,p_email_hash);
  return jsonb_build_object('id',p_id,'phone',v_context.phone,'email',v_context.email);
end;
$$;
