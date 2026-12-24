CREATE OR REPLACE FUNCTION public.review_store_terms_closure(p_publication_id uuid, p_store_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_actor uuid:=(select auth.uid()); v_request private.store_terms_closure_requests;
begin
  perform private.require_store_terms_administrator();
  select c.* into v_request from private.store_terms_closure_requests c
  join public.store_terms_acceptances a on a.id=c.acceptance_id
  join public.store_terms_publications p on p.version=a.document_version and p.published_at is not null
  where p.id=p_publication_id and c.store_id=p_store_id for update of c;
  if not found then raise exception 'closure request unavailable for this publication' using errcode='42501'; end if;
  if v_request.reviewed_at is not null then return true; end if;
  update private.store_terms_closure_requests set reviewed_at=now(),reviewed_by=v_actor where store_id=p_store_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,v_actor,'store.terms_closure_reviewed',jsonb_build_object('publication_id',p_publication_id,'acceptance_id',v_request.acceptance_id));
  return true;
end;
$$;
