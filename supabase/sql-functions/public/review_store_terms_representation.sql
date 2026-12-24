CREATE OR REPLACE FUNCTION public.review_store_terms_representation(p_id uuid, p_approve boolean, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_actor uuid:=(select auth.uid());
begin
  perform private.require_store_terms_administrator();
  if p_approve is null or (not p_approve and length(btrim(coalesce(p_note,''))) not between 5 and 500) then
    raise exception 'review reason required' using errcode='22023';
  end if;
  select p.store_id into v_store from public.store_terms_representation p where p.id=p_id and p.status='pending'
    and exists(select 1 from storage.objects o where o.bucket_id='store-terms-representation' and o.name=p.object_path) for update;
  if not found or not exists(select 1 from public.audit_events a where a.store_id=v_store and a.actor_id=v_actor
    and a.event_type='store.terms_representation_accessed' and a.details->>'proof_id'=p_id::text and a.created_at>=now()-interval '1 day') then
    raise exception 'open the document before completing review' using errcode='55000';
  end if;
  update public.store_terms_representation set status=case when p_approve then 'approved' else 'rejected' end,
    reviewed_by=v_actor,reviewed_at=now(),review_note=case when not p_approve then btrim(p_note) end where id=p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'store.terms_representation_reviewed',jsonb_build_object('proof_id',p_id,'approved',p_approve));
end;
$$;
