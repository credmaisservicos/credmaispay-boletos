CREATE OR REPLACE FUNCTION public.publish_store_terms(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_release public.store_terms_publications; v_actor uuid:=(select auth.uid());
begin
  perform private.require_store_terms_administrator();
  perform pg_advisory_xact_lock(hashtextextended('store_terms_publication',0));
  select * into v_release from public.store_terms_publications where id=p_id for update;
  if not found or v_release.withdrawn_at is not null or v_release.published_at is not null then
    raise exception 'pending proposal unavailable' using errcode='22023';
  end if;
  if v_release.proposed_by=v_actor then raise exception 'a second administrator is required' using errcode='42501'; end if;
  if not private.store_terms_release_ready(p_id) then
    raise exception 'terms release is not ready' using errcode='55000';
  end if;
  perform private.check_store_terms_effective_on(v_release.effective_on);
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  select d.kind,v_release.version,d.title,d.body,v_release.effective_on,v_actor
  from jsonb_to_recordset(v_release.documents) as d(kind text,title text,body text);
  update public.store_terms_publications set published_at=now(),published_by=v_actor where id=p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  select p.store_id,v_actor,'store.terms_published',jsonb_build_object('publication_id',p_id,'version',v_release.version,
    'effective_on',v_release.effective_on,'proposed_by',v_release.proposed_by)
  from public.store_terms_pilot p join public.stores s on s.id=p.store_id where p.enabled and s.active;
end;
$$;
