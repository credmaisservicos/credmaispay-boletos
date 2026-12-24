CREATE OR REPLACE FUNCTION public.finish_store_terms_signing(p_offer uuid, p_actor uuid, p_id uuid, p_phone_hash text, p_email_hash text, p_ip inet, p_user_agent text, p_aal text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_challenge private.store_terms_signing_challenges; v_context record; v_offer public.store_terms_offers; v_acceptance uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_ip is null or p_aal is null or p_aal not in ('aal1','aal2') then return 'unavailable'; end if;
  select * into v_challenge from private.store_terms_signing_challenges
    where id=p_id and offer_id=p_offer and actor_id=p_actor for update;
  if not found then return 'unavailable'; end if;
  select * into v_context from private.available_store_terms_offer(v_challenge.store_id,p_actor) where offer_id=p_offer;
  if not found or v_context.email<>v_challenge.email or v_context.phone<>v_challenge.phone then return 'unavailable'; end if;
  if v_challenge.consumed_at is not null then return 'accepted'; end if;
  if v_challenge.created_at<=now()-interval '10 minutes' then return 'expired'; end if;
  if v_challenge.attempts>=5 then return 'locked'; end if;
  if p_phone_hash is distinct from v_challenge.phone_hash or p_email_hash is distinct from v_challenge.email_hash then
    update private.store_terms_signing_challenges set attempts=attempts+1 where id=p_id;
    return 'wrong_code';
  end if;
  select * into v_offer from public.store_terms_offers where id=p_offer;
  insert into public.store_terms_acceptances(store_id,document_id,document_version,document_sha256,
    rendered_body,commercial_annex,accepted_by,representative_name,representative_cpf_masked,representative_role,authority_declaration,ip,user_agent,aal)
  values(v_offer.store_id,v_offer.document_id,v_context.version,v_context.document_hash,
    v_offer.rendered_body,v_offer.commercial_annex,p_actor,v_offer.representative_name,v_offer.representative_cpf_masked,v_offer.representative_role,
    'Declaro que tenho poderes para representar a loja e aceito o contrato apresentado e seus anexos.',p_ip,left(coalesce(p_user_agent,''),512),p_aal)
  on conflict(store_id,document_id,accepted_by) do nothing returning id into v_acceptance;
  if v_acceptance is not null then
    insert into private.store_terms_pdf_copies(acceptance_id,recipient) values(v_acceptance,v_challenge.email);
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_offer.store_id,p_actor,'store.terms_accepted',jsonb_build_object('acceptance_id',v_acceptance,'offer_id',p_offer,
      'version',v_context.version,'document_sha256',v_context.document_hash,'authority_verified_by',v_offer.authority_verified_by));
  end if;
  update private.store_terms_signing_challenges set consumed_at=now() where id=p_id;
  return 'accepted';
end;
$$;
